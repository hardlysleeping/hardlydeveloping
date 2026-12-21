import type { StudioOffer } from "../../core/src/studio.ts";
import { starterForOffer } from "./starter.ts";
import { validateArtifactFiles } from "./manifest.ts";

export const directions = {
  site: ["Classic menu", "Price explorer"],
  app: ["Checklist", "Two-column board"],
  game: ["Five hits", "Dodge the decoy"],
};
export const enhancements = {
  site: ["search", "budget"],
  app: ["counter", "focus"],
  game: ["streak", "accuracy"],
};
export type Design = {
  headline: string;
  feature: string;
  palette: "orchid" | "ocean" | "citrus";
};
const colors = { orchid: "#723174", ocean: "#075967", citrus: "#964006" };

export function parseDesign(raw: unknown, kind: StudioOffer["kind"]): Design {
  const value = raw as Design;
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).sort().join(",") !== "feature,headline,palette" ||
    typeof value.headline !== "string" ||
    !/^[\p{L}\p{N} .,!?‘’'–-]{3,72}$/u.test(value.headline) ||
    !value.headline.trim() ||
    !enhancements[kind].includes(value.feature) ||
    typeof value.palette !== "string" ||
    !Object.hasOwn(colors, value.palette)
  )
    throw Error("Invalid product design");
  return value;
}

// Only first-party modules can supply executable behavior. Model text is plain copy.
const modules: Record<string, string> = {
  search: `const field=document.createElement('input');field.type='search';field.placeholder='Search menu';field.setAttribute('aria-label','Search menu');filters.before(field);function filterMenu(){for(const li of list.children)li.hidden=!li.textContent.toLowerCase().includes(field.value.toLowerCase())}field.oninput=filterMenu;new MutationObserver(filterMenu).observe(list,{childList:true});`,
  budget: `const toggle=document.createElement('button');toggle.textContent='Under $7';toggle.setAttribute('aria-pressed','false');filters.before(toggle);function limit(){for(const li of list.children)li.hidden=toggle.getAttribute('aria-pressed')==='true'&&Number(li.lastChild.textContent.slice(1))>=7}toggle.onclick=()=>{toggle.setAttribute('aria-pressed',String(toggle.getAttribute('aria-pressed')!=='true'));limit()};new MutationObserver(limit).observe(list,{childList:true});`,
  counter: `const count=document.createElement('output');form.before(count);function recount(){count.textContent=rows.filter(x=>!x.done).length+' remaining · '+rows.filter(x=>x.done).length+' done'}recount();new MutationObserver(recount).observe(document.querySelector('main'),{childList:true,subtree:false});form.parentNode.addEventListener('change',recount);form.parentNode.addEventListener('click',recount);form.addEventListener('submit',recount);`,
  focus: `const focusButton=document.createElement('button');focusButton.textContent='Hide completed';form.after(focusButton);let hide=false;function focusList(){for(const li of document.querySelectorAll('li'))li.hidden=hide&&li.querySelector('input').checked}focusButton.onclick=()=>{hide=!hide;focusButton.textContent=hide?'Show completed':'Hide completed';focusList()};new MutationObserver(focusList).observe(document.querySelector('main'),{childList:true,subtree:true});`,
  streak: `const meter=document.createElement('progress');meter.max=5;meter.value=0;meter.setAttribute('aria-label','Hits toward victory');out.after(meter);new MutationObserver(()=>meter.value=n).observe(out,{childList:true});`,
  accuracy: `const stat=document.createElement('output');out.after(stat);let shots=0,hits=0;function accuracy(){stat.textContent='Accuracy: '+(shots?Math.round(hits*100/shots)+'%':'—')}document.querySelector('#arena').addEventListener('click',e=>{if(shots&&t.disabled&&e.target!==t)return;shots++;if(e.target===t)hits++;accuracy()});document.querySelector('#reset').addEventListener('click',()=>{shots=hits=0;accuracy()});accuracy();`,
};
export function productFiles(
  offer: StudioOffer,
  direction: "A" | "B",
  design?: Design,
) {
  const files = starterForOffer(offer, direction);
  if (!design) return files;
  const { headline, feature, palette } = parseDesign(design, offer.kind);
  return validateArtifactFiles({
    ...files,
    "index.html": files["index.html"].replace(
      "</h1>",
      () => '</h1><p class="tagline">' + headline + "</p>",
    ),
    "style.css":
      files["style.css"] +
      "\n[hidden]{display:none!important}.tagline{padding:12px;border-radius:8px;color:white;background:" +
      colors[palette] +
      "}",
    "app.js": files["app.js"] + "\n;(()=>{" + modules[feature] + "})();\n",
  }).files;
}
