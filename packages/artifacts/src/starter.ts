import type { Idea } from "../../core/src/game.ts";
import type {
  StudioCheck,
  StudioFeature,
  StudioOffer,
} from "../../core/src/studio.ts";
import { validateArtifactFiles, type ArtifactFiles } from "./manifest.ts";

const BASE_STYLE = `*{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#fff8e9;color:#192c29;font:17px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}main{max-width:720px;margin:auto;padding:8% 6%;padding-bottom:12%}h1{font:700 clamp(38px,9vw,68px)/1.05 Georgia,serif;margin:8px 0 18px;letter-spacing:-2px;overflow-wrap:anywhere}small{font-weight:800;text-transform:uppercase;letter-spacing:1.5px;color:#9b4524}p,li,label,span{overflow-wrap:anywhere}button,input{font:inherit;padding:11px 16px;border-radius:12px;border:1px solid #30594a;max-width:100%}button{background:#205842;color:#fff;cursor:pointer}button:hover{background:#944626}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #9b4524;outline-offset:3px}.filters{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}ul{padding:0;margin:0}li{flex-wrap:wrap;list-style:none;padding:14px 0;border-bottom:1px solid #dfcdb5;display:flex;align-items:center;justify-content:space-between;gap:12px}label{min-width:0;display:flex;align-items:center;gap:10px}input[type=checkbox]{width:22px;height:22px;flex:none}input:checked+span{text-decoration:line-through}a{color:#205842;font-weight:700}form{margin:18px 0}form section{display:flex;gap:10px;flex-wrap:wrap}footer{margin-top:28px;padding-top:18px;border-top:1px solid #dfcdb5}#arena{height:230px;position:relative;border:1px solid #deccac;border-radius:16px;margin:16px 0;background:#f4e4c9;overflow:hidden}#target{position:absolute;min-width:54px;min-height:54px;border-radius:50%;padding:0}output{display:block;font-weight:800;margin:12px 0}@media (max-width:480px){main{padding:8% 5%}li{align-items:flex-start}}@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}`;

type MenuItem = { group: string; name: string; price: number };

function menuFor(briefId: string, title: string): MenuItem[] {
  if (briefId.startsWith("city.retail-"))
    return [
      { name: "Grid notebook", group: "Paper", price: 8 },
      { name: "Ink pen", group: "Pens", price: 5 },
      { name: "Postcards", group: "Paper", price: 4 },
    ];
  if (briefId.includes("bakery") || /bread|bakery/i.test(title))
    return [
      { group: "Bread", name: "Rye loaf", price: 7 },
      { group: "Pastry", name: "Apricot twist", price: 4 },
    ];
  return [
    { group: "Food", name: "Egg & cheddar roll", price: 8 },
    { group: "Drinks", name: "Oat latte", price: 5 },
    { group: "Food", name: "Citrus toast", price: 6 },
  ];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeName(value: string): string {
  return value.replace(/[<>&"']/g, "");
}

function serviceSiteFiles(
  briefId: string,
  title: string,
  hours = "Open daily · 7 am – 2 pm",
  alternate = false,
  basket = false,
): ArtifactFiles {
  const name = safeName(title);
  const menu = menuFor(briefId, title);
  const config = {
    hours,
    phone: "(555) 010-0142",
    phoneHref: "tel:+15550100142",
    bookingNote: "No online booking; call ahead during opening hours.",
    menu,
  };
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(name)}</title>
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <main data-app="service-site">
    <header>
      <small data-testid="hours">${escapeHtml(config.hours)}</small>
      <h1 data-edit-id="menu.title">${escapeHtml(name)}</h1>
      <p data-testid="booking">${escapeHtml(config.bookingNote)}</p>
    </header>
    <section class="filters" data-testid="filters" aria-label="Menu filters"></section>
    ${alternate ? '<button id="sort" type="button" aria-pressed="false">Lowest price first</button>' : ""}
    <ul data-testid="menu" aria-label="Menu items"></ul>
    <footer>
      <p>Call <a href="${config.phoneHref}" data-testid="contact">${config.phone}</a></p>
      <p><small>Prices include local pickup. Menu and hours stay on this device.</small></p>
    </footer>
  </main>
  <script src="./app.js" defer></script>
</body>
</html>
`;
  const js = `const config=${JSON.stringify(config)};
const filters=document.querySelector('[data-testid="filters"]');
const list=document.querySelector('[data-testid="menu"]');
${alternate ? "let selected='All';const sort=document.querySelector('#sort');sort.onclick=()=>{sort.setAttribute('aria-pressed',String(sort.getAttribute('aria-pressed')!=='true'));show(selected)};" : ""}
${briefId.startsWith("city.retail-") ? "const favorites=new Set();" : ""}
${basket ? "let total=0;const estimate=document.createElement('output');estimate.textContent='Pickup total: $0';list.before(estimate);const clear=document.createElement('button');clear.textContent='Clear estimate';clear.onclick=()=>{total=0;estimate.textContent='Pickup total: $0'};estimate.after(clear);" : ""}
function show(group){
  list.replaceChildren();
  ${alternate ? "selected=group;const items=[...config.menu.entries()];if(sort.getAttribute('aria-pressed')==='true')items.sort((a,b)=>a[1].price-b[1].price);" : ""}
  for(const [index,item] of ${alternate ? "items" : "config.menu.entries()"}){
    if(group!=='All'&&item.group!==group)continue;
    const li=document.createElement('li');
    li.dataset.editId='menu.item.'+index;
    const label=document.createElement('span');
    label.textContent=item.name;
    const price=document.createElement('strong');
    price.textContent='$'+item.price;
    li.append(label,price);
    ${briefId.startsWith("city.retail-") ? "const wish=document.createElement('button');wish.textContent=favorites.has(index)?'Saved':'Save';wish.onclick=()=>{if(favorites.has(index))favorites.delete(index);else favorites.add(index);wish.textContent=favorites.has(index)?'Saved':'Save'};price.before(wish);" : ""}
    ${basket ? "const buy=document.createElement('button');buy.textContent='Add';buy.onclick=()=>{total+=item.price;estimate.textContent='Pickup total: $'+total};price.before(buy);" : ""}
    list.append(li);
  }
}
const groups=['All',...new Set(config.menu.map(item=>item.group))];
for(const group of groups){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=group;
  button.setAttribute('aria-pressed',String(group==='All'));
  button.addEventListener('click',()=>{
    for(const other of filters.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===button));
    show(group);
  });
  filters.append(button);
}
show('All');
`;
  return validateArtifactFiles({
    "index.html": html,
    "style.css": BASE_STYLE,
    "app.js": js,
  }).files;
}

function utilityAppFiles(
  title: string,
  alternate = false,
  sector = "",
  undo = false,
): ArtifactFiles {
  const field =
    sector === "education"
      ? '<input required aria-label="Answer" placeholder="Answer" maxlength="100">'
      : sector === "it"
        ? '<select aria-label="Priority"><option>Normal</option><option>Urgent</option></select>'
        : sector === "social"
          ? '<select aria-label="Channel"><option>Feed</option><option>Story</option></select>'
          : sector === "health"
            ? '<input aria-label="Reminder time" required type="time">'
            : "";
  const prompt =
    sector === "health"
      ? "Wellness habit"
      : sector === "it"
        ? "Ticket"
        : sector === "education"
          ? "Question"
          : sector === "social"
            ? "Post draft"
            : "New task";
  const name = safeName(title);
  const key = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-v1`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(name)}</title>
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <main data-app="utility-app">
    <small>On this device</small>
    <h1>${escapeHtml(name)}</h1>
    <form data-testid="add-form">
      <section>
        <input required maxlength="80" aria-label="${field ? prompt : "Task"}" placeholder="${prompt}">
        ${field}
        <button type="submit">Add</button>
      </section>
    </form>
    <section class="filters" aria-label="List actions">
      <button type="button" data-testid="clear">Clear completed</button>
    </section>
    ${alternate ? '<section class="lanes"><div><h2>To do</h2><ul data-testid="list"></ul></div><div><h2>Done</h2><ul id="done"></ul></div></section>' : '<ul data-testid="list"></ul>'}
    <p role="status" data-testid="status"></p>
  </main>
  <script src="./app.js" defer></script>
</body>
</html>
`;
  const js = `const form=document.querySelector('form');
const input=form.querySelector('input');
const list=document.querySelector('ul');
const status=document.querySelector('[role=status]');
const key=${JSON.stringify(key)}${sector === "health" ? "+new Date().toDateString()" : ""};
${field ? "const detail=form.querySelector('section').children[1];" : ""}
${undo ? "let removed;const restore=document.createElement('button');restore.textContent='Undo removal';restore.disabled=true;form.after(restore);restore.onclick=()=>{rows.push(removed);restore.disabled=true;save()};" : ""}
let rows=[];
try{
  const saved=JSON.parse(localStorage.getItem(key)||'[]');
  if(Array.isArray(saved))rows=saved.filter(x=>x&&typeof x.name==='string').map(x=>({name:x.name,done:Boolean(x.done),detail:typeof x.detail==="string"?x.detail:""}));
}catch{}
function save(){
  try{localStorage.setItem(key,JSON.stringify(rows));status.textContent='Saved on this device.'}
  catch{status.textContent='Storage unavailable. Changes are temporary.'}
  draw();
}
function draw(){
  list.replaceChildren();
  ${alternate ? "const done=document.querySelector('#done');done.replaceChildren();" : ""}
  ${sector === "it" ? "rows.sort((a,b)=>Number(b.detail==='Urgent')-Number(a.detail==='Urgent'));" : ""}
  for(const row of rows){
    const li=document.createElement('li');
    const label=document.createElement('label');
    const check=document.createElement('input');
    check.type='checkbox';
    check.checked=row.done;
    check.setAttribute('aria-label','Mark '+row.name+' complete');
    check.onchange=()=>{row.done=check.checked;save()};
    const text=document.createElement('span');
    text.textContent=row.name;
    const del=document.createElement('button');
    del.type='button';
    del.textContent='Remove';
    del.onclick=()=>{${undo ? "removed=row;restore.disabled=false;" : ""}rows=rows.filter(x=>x!==row);save()};
    label.append(check,text);
    li.append(label,del);
    ${sector === "education" ? "const reveal=document.createElement('button');reveal.textContent='Reveal';reveal.onclick=()=>{text.textContent=text.textContent===row.name?row.detail:row.name};del.before(reveal);" : field ? "text.textContent=row.detail+' · '+row.name;" : ""}
    ${alternate ? "(row.done?done:list)" : "list"}.append(li);
  }
}
form.onsubmit=e=>{
  e.preventDefault();
  const name=input.value.trim();
  if(name)rows.push({name,done:false${field ? ",detail:detail.value.trim()" : ""}});
  ${sector === "education" ? "detail.value='';" : ""}
  input.value='';
  save();
};
document.querySelector('[data-testid="clear"]').onclick=()=>{rows=rows.filter(x=>!x.done);save()};
draw();
`;
  return validateArtifactFiles({
    "index.html": html,
    "style.css": BASE_STYLE,
    "app.js": js,
  }).files;
}

function miniGameFiles(
  title: string,
  withTimer: boolean,
  alternate = false,
  random = false,
  record = false,
  puzzle = false,
): ArtifactFiles {
  const name = safeName(title);
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(name)}</title>
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <main data-app="mini-game">
    <small>${puzzle ? "Find the next number · Five correct to win" : "Five hits to win"}</small>
    <h1>${escapeHtml(name)}</h1>
    <output aria-live="polite" data-testid="score"></output>
    <p data-testid="timer" hidden></p>
    ${puzzle ? '<p id="series"></p><p>Wrong guess? Lose a step.</p>' : alternate ? "<p>Pick the glowing beacon. A decoy costs one hit.</p>" : ""}
    <div id="arena"><button id="target" type="button">Hit</button></div>
    <button id="reset" type="button">Restart</button>
  </main>
  <script src="./app.js" defer></script>
</body>
</html>
`;
  const js = `const t=document.querySelector('#target');
const out=document.querySelector('output');
const timer=document.querySelector('[data-testid="timer"]');
const withTimer=${withTimer ? "true" : "false"};
${
  puzzle
    ? `const series=document.querySelector('#series');
const choices=[t,...Array.from({length:${alternate ? 3 : 2}},()=>{const b=document.createElement('button');t.after(b);return b})];
function nextPattern(){
 const base=1+Math.floor(Math.random()*12),step=1+Math.floor(Math.random()*6);
 const value=i=>base+step*i${alternate ? "+i*i" : ""};
 series.textContent=n===5?'Complete!':[0,1,2,3].map(value).join(' · ')+' · ?';
 const correct=Math.floor(Math.random()*choices.length);
 choices.forEach((button,i)=>{
 button.disabled=n===5;button.style.cssText="position:static;margin:6px;min-width:54px";button.textContent=value(4)+i-correct;
 button.onclick=()=>{n=i===correct?n+1:Math.max(0,n-1);update()};
 });
}`
    : alternate
      ? "const decoy=document.createElement('button');decoy.id='decoy';decoy.textContent='Decoy';decoy.onclick=()=>{n=Math.max(0,n-1);update()};t.after(decoy);"
      : ""
}
let n=0;
let seconds=30;
let tick=null;
${record ? "let started=0,best=Infinity;const personal=document.createElement('p');out.after(personal);" : ""}
function update(){
  ${record ? "if(n===5){best=Math.min(best,performance.now()-started);personal.textContent='Best: '+(best/1000).toFixed(2)+'s'}" : ""}
  out.textContent=n===5?'You win!':n+' / 5';
  t.disabled=n===5;
  const position=${random ? "Math.floor(Math.random()*70)" : "n*37%70"};
  t.style.left=position+'%';
  t.style.top=(n*23%70)+'%';
  ${puzzle ? "nextPattern();" : alternate ? "decoy.hidden=n===5;decoy.style.top=(n*23%70+45)%80+'%';decoy.style.left=(position+34)%63+'%';" : ""}
}
function stop(){if(tick!==null){clearInterval(tick);tick=null}}
function start(){
  ${record ? "started=performance.now();" : ""}
  stop();
  if(!withTimer){timer.hidden=true;return}
  seconds=30;timer.hidden=false;timer.textContent='Time: '+seconds+'s';
  tick=setInterval(()=>{
    seconds-=1;
    timer.textContent='Time: '+seconds+'s';
    if(seconds<=0){stop();t.disabled=true;${alternate && !puzzle ? "decoy.hidden=true;" : ""}out.textContent='Time! '+n+' / 5'}
  },1000);
}
t.onclick=()=>{n++;update();if(n===5)stop()};
document.querySelector('#reset').onclick=()=>{n=0;stop();start();update();t.focus()};
start();update();
`;
  return validateArtifactFiles({
    "index.html": html,
    "style.css": BASE_STYLE,
    "app.js": js,
  }).files;
}

function optionalSelected(offer: StudioOffer, testId: string): boolean {
  return offer.optionalFeatures.some((feature) => feature.testId === testId);
}

/** Build the first-party original starter for an offer and its chosen scope. */
export function starterForOffer(
  offer: StudioOffer,
  direction: "A" | "B" = "A",
): ArtifactFiles {
  const alternate = direction === "B";
  const files = buildStarter(offer, alternate);
  if (!alternate) return files;
  return validateArtifactFiles({
    ...files,
    "style.css":
      files["style.css"] +
      `
body{background:#14203b;color:#f5f2e7}main{max-width:960px}h1{font-family:system-ui;font-size:clamp(32px,7vw,58px)}small,a{color:#83edcc}button{background:#384872;color:white;border-color:#8299c4}button[aria-pressed=true],button:hover,#target{background:#86f2cd;color:#18213a}button:focus-visible,input:focus-visible{outline-color:#ffce6b}
[data-testid=menu],.lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px;margin-top:16px}
li,.lanes>div{background:#213254;padding:14px;border:1px solid #41567c;border-radius:12px}.lanes li{flex-wrap:wrap;margin-top:8px}.lanes h2{margin:0;font-size:20px}#done li{background:#1c454d}
#arena{background:radial-gradient(#486088 1px,transparent 2px) 0 0/20px 20px #10182b;border-color:#496895}#target{box-shadow:0 0 20px #86f2cd}#decoy{position:absolute;padding:10px 6px;font-size:14px;border-radius:50%;background:#743a55}
`,
  }).files;
}

function buildStarter(offer: StudioOffer, alternate: boolean): ArtifactFiles {
  const has = (id: string) =>
    offer.requiredFeatures.some((f) => f.testId === id);
  if (offer.kind === "site")
    return serviceSiteFiles(
      offer.briefId,
      offer.title,
      offer.briefId.includes("bakery")
        ? "Open Sunday · 7 am – 2 pm"
        : undefined,
      alternate,
      has("basket"),
    );
  if (offer.kind === "app")
    return utilityAppFiles(
      offer.title,
      alternate,
      offer.briefId.startsWith("city.")
        ? offer.briefId.slice(5).split("-")[0]
        : "",
      has("undo"),
    );
  return miniGameFiles(
    offer.title,
    optionalSelected(offer, "timer"),
    alternate,
    has("games"),
    has("record"),
    has("puzzle"),
  );
}

/** Backwards-compatible Idea starter used by the original demo/tests. */
export function starter(idea: Idea): ArtifactFiles {
  if (idea.kind === "site") {
    const hours =
      idea.id === "weekend.bakery" ? "Open Sunday · 7 am – 2 pm" : undefined;
    return serviceSiteFiles(idea.id, idea.title, hours);
  }
  if (idea.kind === "app") return utilityAppFiles(idea.title);
  return miniGameFiles(idea.title, false);
}

export function offerFromIdea(idea: Idea): StudioOffer {
  const requiredFeatures: StudioFeature[] = idea.tests.map((testId, index) => ({
    id: `base.${testId}`,
    title: testId,
    requirement: `Observable ${testId} check`,
    testId,
    workPoints: Math.max(
      1,
      Math.ceil((idea.days * 10) / Math.max(1, idea.tests.length + index)),
    ),
  }));
  return {
    briefId: idea.id,
    categoryId:
      idea.kind === "site"
        ? "service-site"
        : idea.kind === "app"
          ? "utility-app"
          : "mini-game",
    kind: idea.kind,
    title: idea.title,
    client: idea.client,
    clientPriority: idea.goal,
    audience: idea.audience,
    need: idea.goal,
    constraints: ["Original local files only"],
    days: idea.days,
    feeCents: idea.fee,
    baseWorkPoints: 1,
    baseRequirements: ["Responsive local page"],
    requiredFeatures,
    optionalFeatures: [],
    tests: [...idea.tests],
  };
}

const CHECK_LABELS: Record<string, string> = {
  hours: "Visible opening hours",
  prices: "Menu prices and groups",
  filter: "Touch and keyboard filter",
  contact: "Local contact path",
  add: "Add items",
  complete: "Complete items",
  remove: "Remove items",
  reload: "Reload persistence",
  clear: "Clear completed",
  input: "Input control",
  score: "Visible score",
  finish: "Win condition",
  restart: "Restart",
  timer: "Timed round",
};

function checkPassed(testId: string, files: ArtifactFiles): boolean {
  const html = files["index.html"] ?? "";
  const js = files["app.js"] ?? "";
  const css = files["style.css"] ?? "";
  const all = `${html}\n${js}\n${css}`;
  switch (testId) {
    case "basket":
      return js.includes("total+=item.price");
    case "record":
      return js.includes("best=Math.min");
    case "undo":
      return js.includes("rows.push(removed)");
    case "social":
      return html.includes("Channel") && js.includes("detail.value");
    case "education":
      return js.includes("reveal.onclick");
    case "it":
      return js.includes("rows.sort") && html.includes("Urgent");
    case "health":
      return html.includes('type="time"') && js.includes("toDateString");
    case "puzzle":
      return js.includes("nextPattern()") && html.includes("series");
    case "games":
      return js.includes("Math.random()");
    case "retail":
      return js.includes("favorites.add");
    case "hours":
      return /data-testid="hours"/.test(html) && /am/i.test(all);
    case "prices":
      return /price/i.test(js) && /\$/.test(js) && /<ul/.test(html);
    case "filter":
      return (
        /filters/.test(html) &&
        /addEventListener\('click'/.test(js) &&
        /'All'/.test(js)
      );
    case "contact":
      return /href="tel:/.test(html) && /No online booking/.test(html);
    case "add":
      return /<form/.test(html) && /onsubmit/.test(js);
    case "complete":
      return /type='checkbox'|type="checkbox"/.test(js) && /\.done/.test(js);
    case "remove":
      return /textContent='Remove'/.test(js) && /rows\.filter/.test(js);
    case "reload":
      return (
        /localStorage\.getItem/.test(js) && /localStorage\.setItem/.test(js)
      );
    case "clear":
      return /Clear completed/.test(html) && /data-testid="clear"/.test(js);
    case "input":
      return /id="target"/.test(html) && /t\.onclick/.test(js);
    case "score":
      return /aria-live="polite"/.test(html) && /out\.textContent/.test(js);
    case "finish":
      return /n===5/.test(js) && /You win!/.test(js);
    case "restart":
      return /#reset/.test(js) && /\.focus\(\)/.test(js);
    case "timer":
      return /setInterval/.test(js) && /data-testid="timer"/.test(html);
    default:
      return false;
  }
}

/** Deterministic local review of starter source markers, one per promised test. */
export function checkStarterFiles(
  files: ArtifactFiles,
  testIds: readonly string[],
): StudioCheck[] {
  const validated = validateArtifactFiles(files).files;
  return testIds.map((id) => {
    const passed = checkPassed(id, validated);
    return {
      id,
      label: CHECK_LABELS[id] ?? id,
      result: passed ? "pass" : "fail",
      evidence: passed
        ? `Starter source contains the ${id} behavior and controls.`
        : `The ${id} behavior marker is missing from the starter source.`,
    };
  });
}
