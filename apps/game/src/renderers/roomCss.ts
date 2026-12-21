/**
 * Room renderer styles. They live with the renderer, not the game shell, and
 * read colors, fonts, spacing and radii from the independent theme tokens.
 */
export const ROOM_CSS = `
[data-renderer="room"] {
  position: relative;
  overflow: hidden;
  height: 215px;
  border-radius: var(--radius-scene, 18px);
  background: linear-gradient(var(--sky, #c5e6d4) 78%, var(--floor, #b77c52) 78%);
  isolation: isolate;
}
[data-renderer="room"] > div {
  position: absolute;
}
.hd-window {
  height: 106px;
  width: 116px;
  bottom: 76px;
  right: 8%;
  background: #96bfce;
  border: 8px solid #fff5da;
  box-shadow: 0 7px #6b797861;
}
.hd-window:before {
  content: "";
  position: absolute;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--sun, #ffcc70);
  top: 8px;
  left: 12px;
}
.hd-window i {
  position: absolute;
  bottom: 0;
  background: #638b93;
  width: 32%;
  height: 25%;
}
.hd-window i:nth-child(2) {
  height: 41%;
  left: 32%;
}
.hd-window i:nth-child(3) {
  height: 58%;
  left: 64%;
}
.hd-desk {
  bottom: 14px;
  right: 12%;
  width: 218px;
  height: 70px;
  border: 12px solid #754c37;
  border-bottom: 0;
}
.hd-monitor {
  right: calc(12% + 88px);
  bottom: 84px;
  width: 92px;
  height: 64px;
  background: repeating-linear-gradient(0deg, #24404d 0 7px, #91ebcb 7px 9px);
  border: 8px solid #23313b;
  border-radius: 6px;
}
.hd-person {
  bottom: 6px;
  right: calc(12% + 30px);
  height: 80px;
  width: 64px;
  background: #ef855e;
  border-radius: 28px 28px 8px 8px;
  box-shadow: inset 0 -44px #345664;
}
.hd-person:before {
  content: "";
  display: block;
  position: absolute;
  top: -42px;
  left: 4px;
  width: 54px;
  height: 50px;
  border-radius: 22px;
  background: #d99366;
  box-shadow: inset -12px 19px #442f36;
}
.hd-plant {
  bottom: 30px;
  right: calc(12% + 216px);
  color: #286d46;
  font-size: 70px;
}
.hd-stats {
  top: 18px;
  left: 18px;
  color: var(--panel-fg, #173434);
  background: var(--panel, #faf7e6);
  padding: 12px 18px;
  border-radius: var(--radius-panel, 12px);
  border: 1px solid var(--line, transparent);
  font: var(--font-body, 16px/1.45 system-ui);
  max-width: calc(100% - 36px);
}
.hd-stats span,
.hd-stats strong,
.hd-stats em {
  display: block;
}
.hd-stats strong {
  font-size: 29px;
  line-height: 1.2;
}
.hd-stats em {
  font-style: normal;
  font-size: 12px;
  opacity: 0.86;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hd-stats [data-scene="allocation"] {
  display: block;
  font-size: 11px;
  line-height: 1.3;
  opacity: 0.78;
  overflow-wrap: anywhere;
}
@media (max-width: 600px) {
  [data-renderer="room"] {
    height: 245px;
  }
  .hd-stats {
    font-size: 12px;
    padding: 8px;
    top: 9px;
    left: 10px;
    max-width: calc(100% - 20px);
  }
  .hd-stats strong {
    font-size: 20px;
  }
  .hd-stats em {
    font-size: 10.5px;
  }
  .hd-plant {
    display: none;
  }
}
`;
