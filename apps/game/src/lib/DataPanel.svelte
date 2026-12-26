<script lang="ts">
  import {
    DataTransferRepository,
    ProfileRepository,
    type HardlyDatabase,
    type StoredProfile,
  } from "../../../../packages/persistence/src/index.ts";
  import type { SaveSlotSummary } from "../../../../packages/persistence/src/transfer.ts";
  import { formatBytes, removeSave, renameSave } from "./workspace.ts";
  import type { AuthUser, SyncStatus, SyncTransport } from "./sync.ts";

  type Props = {
    db?: HardlyDatabase | null;
    profile?: StoredProfile | null;
    profiles?: StoredProfile[];
    saves?: SaveSlotSummary[];
    lastSavedAt?: number | null;
    busy?: boolean;
    error?: string;
    notice?: string;
    onerror?: (message: string) => void;
    onnotice?: (message: string) => void;
    onswitchprofile?: (profileId: string) => void | Promise<void>;
    onswitchsave?: (saveId: string) => void | Promise<void>;
    onnewsave?: () => void | Promise<void>;
    onchanged?: () => void | Promise<void>;
    onreload?: () => void | Promise<void>;
    onsyncprofile?: (profileId: string) => void | Promise<void>;
    onlocalmutated?: () => void | Promise<void>;
    user?: AuthUser | null;
    transport?: SyncTransport | null;
    syncStatus?: SyncStatus | null;
    syncConflictName?: string | null;
    pendingSignup?: boolean;
    onsignup?: (email: string, password: string) => void | Promise<void>;
    onsignin?: (email: string, password: string) => void | Promise<void>;
    onsignout?: () => void | Promise<void>;
    ondeleteaccount?: (password: string) => void | Promise<void>;
    onuploadactive?: () => void | Promise<void>;
    onstartfresh?: () => void | Promise<void>;
    onsyncnow?: () => void | Promise<void>;
  };

  let {
    db = null,
    profile = null,
    profiles = [],
    saves = [],
    lastSavedAt = null,
    busy = false,
    error = "",
    notice = "",
    onerror,
    onnotice,
    onswitchprofile,
    onswitchsave,
    onnewsave,
    onchanged,
    onreload,
    onsyncprofile,
    onlocalmutated,
    user = null,
    transport = null,
    syncStatus = null,
    syncConflictName = null,
    pendingSignup = false,
    onsignup,
    onsignin,
    onsignout,
    ondeleteaccount,
    onuploadactive,
    onstartfresh,
    onsyncnow,
  }: Props = $props();

  let working = $state(false);
  let accountEmail = $state("");
  let accountPassword = $state("");
  const statusLabel = $derived.by(() => {
    switch (syncStatus) {
      case "syncing":
        return "Syncing…";
      case "synced":
        return "Synced";
      case "offline":
        return "Offline — saved locally";
      case "conflict":
        return syncConflictName
          ? `Conflict copy created — ${syncConflictName}`
          : "Conflict copy created";
      case "saved_locally":
        return "Saved locally";
      default:
        break;
    }
    if (profile?.conflictNotice) return profile.conflictNotice;
    if (profile?.kind === "cloud") {
      if (profile.dirty || !profile.lastSyncedAt) return "Saved locally";
      return "Synced";
    }
    return "Saved locally";
  });
  let saveInput = $state<HTMLInputElement | null>(null);
  let profileInput = $state<HTMLInputElement | null>(null);
  const locked = $derived(busy || working);

  function describe(reason: unknown): string {
    return reason instanceof Error ? reason.message : String(reason);
  }

  function requireDb(): HardlyDatabase {
    if (!db) throw Error("Data storage is not ready yet.");
    return db;
  }

  function requireProfile(): StoredProfile {
    if (!profile) throw Error("No active profile is open.");
    return profile;
  }

  function formatWhen(value: number): string {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Unknown time";
    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function safeFilename(value: string): string {
    const cleaned = value.trim().replace(/[^A-Za-z0-9._-]+/g, "-");
    return cleaned.length ? cleaned : "hardlydeveloping";
  }

  function download(bytes: Uint8Array, filename: string): void {
    const blob = new Blob([new Uint8Array(bytes)], {
      type: "application/gzip",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function runData(action: () => Promise<void> | void): Promise<void> {
    if (locked) return;
    working = true;
    onerror?.("");
    onnotice?.("");
    try {
      await action();
    } catch (reason) {
      onerror?.(describe(reason));
    } finally {
      working = false;
    }
  }

  function newProfile() {
    void runData(async () => {
      const storage = requireDb();
      const suggested = `Player ${profiles.length + 1}`;
      const input = prompt("New profile name", suggested);
      if (input === null) return;
      const name = input.trim();
      if (!name) throw Error("Profile name is required");
      if (name.length > 80)
        throw Error("Profile name must be 80 characters or fewer");
      const created = await new ProfileRepository(storage).create(name);
      if (onswitchprofile) await onswitchprofile(created.id);
      else {
        await onchanged?.();
        onnotice?.(`Created profile "${created.name}".`);
      }
    });
  }

  function renameProfile() {
    void runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      const input = prompt("Rename profile", current.name);
      if (input === null) return;
      const name = input.trim();
      if (!name) throw Error("Profile name is required");
      if (name.length > 80)
        throw Error("Profile name must be 80 characters or fewer");
      if (current.kind === "cloud") {
        if (!current.cloudId)
          throw Error("Cloud profile is missing its server id.");
        if (!transport || !user)
          throw Error("Sign in to rename a cloud profile.");
        await transport.renameProfile(current.cloudId, name);
      }
      const updated = await new ProfileRepository(storage).rename(
        current.id,
        name,
      );
      await onchanged?.();
      onnotice?.(`Renamed profile to "${updated.name}".`);
    });
  }

  function deleteProfile() {
    void runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      if (profiles.length <= 1) throw Error("Cannot delete the only profile.");
      if (
        !confirm(
          `Delete profile "${current.name}" and all its saves? This cannot be undone.`,
        )
      )
        return;
      if (current.kind === "cloud") {
        if (!current.cloudId)
          throw Error("Cloud profile is missing its server id.");
        if (!transport || !user)
          throw Error("Sign in to delete a cloud profile.");
        await transport.deleteProfile(current.cloudId);
      }
      const repo = new ProfileRepository(storage);
      await repo.remove(current.id);
      const remaining = await repo.list();
      const next = remaining[0];
      if (!next) throw Error("No profile remains.");
      if (onswitchprofile) await onswitchprofile(next.id);
      else {
        await onchanged?.();
        onnotice?.(`Deleted profile "${current.name}".`);
      }
    });
  }

  function switchProfile(profileId: string) {
    void runData(async () => {
      if (!onswitchprofile) return;
      await onswitchprofile(profileId);
    });
  }

  function syncProfile(profileId: string) {
    void runData(async () => {
      if (!onsyncprofile) return;
      await onsyncprofile(profileId);
    });
  }

  function createAccount() {
    void runData(async () => {
      const email = accountEmail.trim();
      if (!email) throw Error("Email is required.");
      if (!accountPassword) throw Error("Password is required.");
      if (!onsignup) throw Error("Account service is not ready.");
      await onsignup(email, accountPassword);
      accountPassword = "";
    });
  }

  function signIn() {
    void runData(async () => {
      const email = accountEmail.trim();
      if (!email) throw Error("Email is required.");
      if (!accountPassword) throw Error("Password is required.");
      if (!onsignin) throw Error("Account service is not ready.");
      await onsignin(email, accountPassword);
      accountPassword = "";
    });
  }

  function signOut() {
    void runData(async () => {
      if (!onsignout) return;
      await onsignout();
      accountPassword = "";
    });
  }

  function syncNow() {
    void runData(async () => {
      if (!onsyncnow) return;
      await onsyncnow();
    });
  }

  function uploadActiveProfile() {
    void runData(async () => {
      if (!onuploadactive) return;
      await onuploadactive();
    });
  }

  function startFresh() {
    void runData(async () => {
      if (!onstartfresh) return;
      await onstartfresh();
    });
  }

  function deleteAccount() {
    void runData(async () => {
      if (!accountPassword)
        throw Error("Enter your password to delete the account.");
      if (!ondeleteaccount) throw Error("Account service is not ready.");
      await ondeleteaccount(accountPassword);
      accountPassword = "";
    });
  }

  function switchSave(saveId: string) {
    void runData(async () => {
      if (!onswitchsave) return;
      await onswitchsave(saveId);
    });
  }

  function newSave() {
    void runData(async () => {
      if (!onnewsave) return;
      await onnewsave();
    });
  }

  function renameSaveAction(save: SaveSlotSummary) {
    void runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      const input = prompt("Rename save", save.name);
      if (input === null) return;
      const name = input.trim();
      if (!name) throw Error("Save name is required");
      if (name.length > 80)
        throw Error("Save name must be 80 characters or fewer");
      await renameSave(storage, current.id, save.id, name);
      await onlocalmutated?.();
      await onchanged?.();
      onnotice?.(`Renamed save to "${name}".`);
    });
  }

  function deleteSaveAction(save: SaveSlotSummary) {
    void runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      if (!confirm(`Delete save "${save.name}"? This cannot be undone.`))
        return;
      await removeSave(storage, current.id, save.id);
      await onlocalmutated?.();
      if (save.active) await onreload?.();
      else await onchanged?.();
      onnotice?.(`Deleted save "${save.name}".`);
    });
  }

  async function exportSave() {
    await runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      const active = saves.find((save) => save.active) ?? saves[0];
      if (!active) throw Error("No save to export yet.");
      const bytes = await new DataTransferRepository(storage).exportSave(
        current.id,
        active.id,
      );
      const filename = `${safeFilename(active.name)}.hdsave`;
      download(bytes, filename);
      onnotice?.(`Exported ${filename}.`);
    });
  }

  async function handleImportSave(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const imported = await new DataTransferRepository(storage).importSave(
        current.id,
        bytes,
      );
      await onlocalmutated?.();
      await onchanged?.();
      onnotice?.(`Imported save "${imported.name}".`);
    });
  }

  async function exportProfile() {
    await runData(async () => {
      const storage = requireDb();
      const current = requireProfile();
      const bytes = await new DataTransferRepository(storage).exportProfile(
        current.id,
      );
      const filename = `${safeFilename(current.name)}.hdprofile`;
      download(bytes, filename);
      onnotice?.(`Exported ${filename}.`);
    });
  }

  async function handleImportProfile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await runData(async () => {
      const storage = requireDb();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const imported = await new DataTransferRepository(storage).importProfile(
        bytes,
      );
      if (onswitchprofile) await onswitchprofile(imported.id);
      else await onchanged?.();
      onnotice?.(`Imported profile "${imported.name}".`);
    });
  }
</script>

<div class="data-panel">
  {#if error}
    <p class="error" role="alert">{error}</p>
  {/if}
  {#if notice}
    <p class="notice" role="status">{notice}</p>
  {/if}
  {#if !db || !profile}
    <p class="muted small">Data is not ready yet.</p>
  {:else}
    <div class="autosave-line">
      {#if lastSavedAt}
        <p class="small" role="status">
          Saved locally · {formatWhen(lastSavedAt)}
        </p>
      {:else}
        <p class="small muted">Nothing saved yet.</p>
      {/if}
    </div>

    <section class="panel-section" aria-label="Profile">
      <div class="panel-head">
        <h3>Profile</h3>
        <p class="muted small">
          Each profile keeps its own save files on this device.
        </p>
      </div>
      <div class="profile-list">
        {#each profiles as item (item.id)}
          <article
            class="mini-card"
            class:current={item.id === profile.id}
            aria-current={item.id === profile.id ? "true" : undefined}
          >
            <div class="mini-head">
              <strong>{item.name}</strong>
              <span class="pill">
                {item.kind === "cloud" ? "Cloud" : "Local"}
              </span>
            </div>
            {#if item.id === profile.id}
              <div class="row">
                <button
                  class="secondary"
                  type="button"
                  disabled={locked}
                  onclick={renameProfile}
                >
                  Rename profile
                </button>
                <button
                  class="danger"
                  type="button"
                  disabled={locked}
                  onclick={deleteProfile}
                >
                  Delete profile
                </button>
              </div>
            {:else}
              <button
                class="secondary"
                type="button"
                disabled={locked}
                onclick={() => switchProfile(item.id)}
              >
                Switch to {item.name}
              </button>
            {/if}
            {#if item.kind === "local" && user && onsyncprofile}
              <button
                class="ghost"
                type="button"
                disabled={locked}
                onclick={() => syncProfile(item.id)}
              >
                Sync this profile to my account
              </button>
            {/if}
          </article>
        {/each}
      </div>
      <div class="row">
        <button
          class="secondary"
          type="button"
          disabled={locked}
          onclick={newProfile}
        >
          New profile
        </button>
      </div>
    </section>

    <section class="panel-section" aria-label="Account">
      <div class="panel-head">
        <h3>Account</h3>
        <p class="muted small">
          Sync profiles between devices with a hosted account.
        </p>
      </div>
      {#if !user}
        <div class="account-form">
          <label class="field">
            <span>Email</span>
            <input
              type="email"
              name="account-email"
              autocomplete="email"
              bind:value={accountEmail}
              disabled={locked}
            />
          </label>
          <label class="field">
            <span>Password</span>
            <input
              type="password"
              name="account-password"
              autocomplete="current-password"
              bind:value={accountPassword}
              disabled={locked}
            />
          </label>
          <div class="row">
            <button type="button" disabled={locked} onclick={createAccount}>
              Create account
            </button>
            <button
              class="secondary"
              type="button"
              disabled={locked}
              onclick={signIn}
            >
              Sign in
            </button>
          </div>
        </div>
      {:else}
        <p class="small account-email"><strong>{user.email}</strong></p>
        {#if pendingSignup}
          <p class="muted small">
            Your account is ready. Choose what to do with this device's profiles
            — nothing is uploaded until you choose.
          </p>
          <div class="row">
            <button
              type="button"
              disabled={locked}
              onclick={uploadActiveProfile}
            >
              Upload active profile
            </button>
            <button
              class="secondary"
              type="button"
              disabled={locked}
              onclick={startFresh}
            >
              Start fresh
            </button>
          </div>
        {/if}
        <p class="small account-status" role="status">{statusLabel}</p>
        <div class="row">
          <button type="button" disabled={locked} onclick={syncNow}>
            Sync now
          </button>
          <button
            class="secondary"
            type="button"
            disabled={locked}
            onclick={signOut}
          >
            Sign out
          </button>
        </div>
        <div class="account-form">
          <label class="field">
            <span>Password</span>
            <input
              type="password"
              name="account-delete-password"
              autocomplete="current-password"
              bind:value={accountPassword}
              disabled={locked}
            />
          </label>
          <div class="row">
            <button
              class="danger"
              type="button"
              disabled={locked}
              onclick={deleteAccount}
            >
              Delete account
            </button>
          </div>
        </div>
      {/if}
    </section>

    <section class="panel-section" aria-label="Saves">
      <div class="panel-head">
        <h3>Saves</h3>
        <p class="muted small">
          Local save files for the active profile. Exported files end in
          .hdsave.
        </p>
      </div>
      {#if saves.length === 0}
        <p class="muted small">No saves yet.</p>
      {:else}
        <ul class="plain-list" aria-label="Saves">
          {#each saves as save (save.id)}
            <li>
              <div class="mini-head">
                <strong>{save.name}</strong>
                {#if save.active}
                  <span class="pill">Active</span>
                {/if}
              </div>
              <small>
                Updated {formatWhen(save.updatedAt)} · {formatBytes(save.bytes)}
              </small>
              <div class="row">
                <button
                  class="secondary"
                  type="button"
                  disabled={locked || save.active}
                  onclick={() => switchSave(save.id)}
                >
                  Switch
                </button>
                <button
                  class="ghost"
                  type="button"
                  disabled={locked}
                  onclick={() => renameSaveAction(save)}
                >
                  Rename
                </button>
                <button
                  class="danger"
                  type="button"
                  disabled={locked}
                  onclick={() => deleteSaveAction(save)}
                >
                  Delete
                </button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="row">
        <button type="button" disabled={locked} onclick={newSave}>
          New save
        </button>
        <button
          class="secondary"
          type="button"
          disabled={locked || saves.length === 0}
          onclick={exportSave}
        >
          Export .hdsave
        </button>
        <button
          class="secondary"
          type="button"
          disabled={locked}
          onclick={() => saveInput?.click()}
        >
          Import .hdsave
        </button>
        <input
          bind:this={saveInput}
          class="hidden-file"
          type="file"
          accept=".hdsave"
          aria-label="Import save file"
          onchange={handleImportSave}
        />
      </div>
    </section>

    <section class="panel-section" aria-label="Backup">
      <div class="panel-head">
        <h3>Backup</h3>
        <p class="muted small">
          Export this profile and all of its saves as one portable .hdprofile
          file.
        </p>
      </div>
      <div class="row">
        <button
          class="secondary"
          type="button"
          disabled={locked}
          onclick={exportProfile}
        >
          Export .hdprofile
        </button>
        <button
          class="secondary"
          type="button"
          disabled={locked}
          onclick={() => profileInput?.click()}
        >
          Import .hdprofile
        </button>
        <input
          bind:this={profileInput}
          class="hidden-file"
          type="file"
          accept=".hdprofile"
          aria-label="Import profile file"
          onchange={handleImportProfile}
        />
      </div>
      <p class="muted small">
        Install this app from your browser's Install option. On iPhone: Share →
        Add to Home Screen.
      </p>
    </section>
  {/if}
</div>

<style>
  .data-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    width: 100%;
  }
  .data-panel *,
  .data-panel *::before,
  .data-panel *::after {
    box-sizing: border-box;
  }
  h3,
  h4,
  p {
    margin: 0;
  }
  h3 {
    font: var(--font-display);
    font-size: 20px;
    letter-spacing: -0.8px;
  }
  .panel-section,
  .panel-head,
  .profile-list,
  .plain-list li {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .panel-head {
    gap: 4px;
  }
  .profile-list {
    gap: 6px;
  }
  .mini-card {
    background: var(--panel);
    color: var(--panel-fg);
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .mini-card.current {
    border-color: var(--accent);
  }
  .mini-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .pill {
    display: inline-block;
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 1px 7px;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
  .plain-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .plain-list li {
    gap: 4px;
    padding: 8px 0;
    border-bottom: 1px solid var(--line);
  }
  .plain-list small {
    color: var(--muted);
    font-size: 12px;
  }
  .row {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    min-width: 0;
  }
  .account-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .account-email,
  .account-status {
    overflow-wrap: anywhere;
  }
  .account-status {
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    padding: 8px 10px;
    background: var(--panel);
    color: var(--panel-fg);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .field input {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    min-height: 40px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    background: var(--panel);
    color: var(--panel-fg);
    font: var(--font-body);
    font-size: 16px;
    line-height: 1.25;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 12px;
  }
  .autosave-line {
    border: 1px solid var(--line);
    border-radius: var(--radius-control);
    padding: 8px 10px;
    background: var(--panel);
    color: var(--panel-fg);
    overflow-wrap: anywhere;
  }
  .error {
    margin: 0;
    padding: 10px 12px;
    border: 1px solid #b23f2a;
    border-radius: var(--radius-control);
    color: #7c2418;
    background: #fff2ed;
    overflow-wrap: anywhere;
  }
  .notice {
    margin: 0;
    padding: 10px 12px;
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    color: var(--panel-fg);
    overflow-wrap: anywhere;
  }
  button {
    cursor: pointer;
    border: 0;
    border-radius: var(--radius-control);
    padding: 9px 12px;
    min-height: 38px;
    background: var(--accent);
    color: var(--on-accent);
    font: var(--font-button);
    max-width: 100%;
    white-space: normal;
    text-align: center;
  }
  button:disabled {
    opacity: 0.42;
    cursor: default;
  }
  button.ghost,
  button.secondary {
    background: transparent;
    border: 1px solid currentColor;
    color: inherit;
  }
  button.danger {
    background: #a33828;
    color: #fff;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  .hidden-file {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
  }
  @media (max-width: 760px) {
    .data-panel {
      gap: 10px;
    }
    button {
      min-height: 44px;
      padding: 9px 12px;
      font-size: 13px;
    }
    .small,
    .plain-list small,
    .field {
      font-size: 13px;
      line-height: 1.4;
    }
    .field input {
      min-height: 44px;
    }
    h3 {
      font-size: 20px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      scroll-behavior: auto !important;
      transition: none !important;
      animation: none !important;
    }
  }
</style>
