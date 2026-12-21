import { strToU8, zipSync } from "fflate";
import type { Idea } from "./game.ts";
export type Files = Record<string, string>;
export function validate(raw: unknown): Files {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Invalid response");
  const files = raw as Files,
    keys = Object.keys(files);
  if (
    keys.length !== 3 ||
    !["index.html", "style.css", "app.js"].every(
      (k) =>
        Object.hasOwn(files, k) &&
        typeof files[k] === "string" &&
        files[k].trim().length > 0,
    )
  )
    throw Error("Expected exactly three source files");
  if (new TextEncoder().encode(JSON.stringify(files)).length > 256000)
    throw Error("Too large");
  return files;
}
export function archive(files: Files) {
  return zipSync(
    Object.fromEntries(
      Object.entries(validate(files)).map(([name, data]) => [
        name,
        strToU8(data),
      ]),
    ),
  );
}
const styles = `*{box-sizing:border-box}body{margin:0;background:#fff8e9;color:#192c29;font:17px/1.5 system-ui}main{max-width:660px;margin:auto;padding:8% 6%}h1{font:700 clamp(38px,8vw,68px)/1.1 Georgia;margin:8px 0 24px;letter-spacing:-2px}small{font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#9b4524}button,input{font:inherit;padding:10px 15px;border-radius:12px;border:1px solid #30594a;max-width:100%}button{background:#205842;color:white;cursor:pointer}button:hover{background:#944626}section{display:flex;gap:10px;flex-wrap:wrap}ul{padding:0}li{list-style:none;padding:14px 0;border-bottom:1px solid #dfcdb5;display:flex;align-items:center;justify-content:space-between;gap:12px;overflow-wrap:anywhere}label{min-width:0}input:checked+span{text-decoration:line-through}#arena{height:230px;position:relative;border:1px solid #deccac;border-radius:16px;margin:16px 0;background:#f4e4c9}#target{position:absolute;min-width:52px;min-height:52px;border-radius:50%}`;
export function starter(idea: Idea): Files {
  // Only first-party recipes are run by this demo. The AI CLI writes untrusted source for review.
  const name = idea.title.replace(/[<>&"']/g, "");
  let body = "",
    js = "";
  if (idea.kind === "site") {
    const baker = idea.id === "weekend.bakery";
    const menu = baker
      ? [
          ["Bread", "Rye loaf", 7],
          ["Pastry", "Apricot twist", 4],
        ]
      : [
          ["Food", "Egg & cheddar roll", 8],
          ["Drinks", "Oat latte", 5],
          ["Food", "Citrus toast", 6],
        ];
    body =
      "<small>Open " +
      (baker ? "Sunday" : "daily") +
      " · 7 am – 2 pm</small><h1>" +
      name +
      "</h1><section></section><ul></ul>";
    js = `const items=${JSON.stringify(menu)};
function show(type){const list=document.querySelector('ul');list.replaceChildren();for(const [group,name,price] of items){if(type!=='All'&&type!==group)continue;const li=document.createElement('li');li.textContent=name+' · $'+price;list.append(li)}}
for(const group of new Set(['All',...items.map(x=>x[0])])){const b=document.createElement('button');b.textContent=group;b.onclick=()=>show(group);document.querySelector('section').append(b)}show('All');`;
  } else if (idea.kind === "app") {
    body =
      "<small>On this device</small><h1>" +
      name +
      '</h1><form><section><input required maxlength="80" aria-label="Task" placeholder="New task"><button>Add</button></section></form><ul></ul><p role="status"></p>';
    js = `const form=document.querySelector('form'),input=form.querySelector('input'),list=document.querySelector('ul'),key='shift-notes-v1';let rows=[];
try{const saved=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(saved))rows=saved.filter(x=>x&&typeof x.name==='string')}catch{}
function draw(){list.replaceChildren();for(const row of rows){const li=document.createElement('li'),label=document.createElement('label'),check=document.createElement('input'),text=document.createElement('span'),del=document.createElement('button');check.type='checkbox';check.checked=row.done;check.onchange=()=>{row.done=check.checked;save()};text.textContent=row.name;del.textContent='Remove';del.onclick=()=>{rows=rows.filter(x=>x!==row);save()};label.append(check,text);li.append(label,del);list.append(li)}}
function save(){try{localStorage.setItem(key,JSON.stringify(rows))}catch{document.querySelector('[role=status]').textContent='Storage unavailable. Changes are temporary.'}draw()}
form.onsubmit=e=>{e.preventDefault();if(input.value.trim())rows.push({name:input.value.trim(),done:false});input.value='';save()};draw();`;
  } else {
    body =
      "<small>Five hits to win</small><h1>" +
      name +
      '</h1><output aria-live="polite"></output><div id="arena"><button id="target">Hit</button></div><button id="reset">Restart</button>';
    js = `const t=document.querySelector('#target'),out=document.querySelector('output');let n=0;function update(){out.textContent=n===5?'You win!':n+' / 5';t.disabled=n===5;t.style.left=(n*37%70)+'%';t.style.top=(n*23%70)+'%'}t.onclick=()=>{n++;update()};document.querySelector('#reset').onclick=()=>{n=0;update();t.focus()};update();`;
  }
  return validate({
    "index.html":
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      name +
      '</title><link rel="stylesheet" href="./style.css"><main>' +
      body +
      '</main><script src="./app.js" defer></script></html>',
    "style.css": styles,
    "app.js": js,
  });
}
