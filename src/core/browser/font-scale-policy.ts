import { fontScaleLimits } from "@/core/settings/theme-options";

export const fontScaleKey = "everunfold.font-scale";
export const fontScaleOverride = "--public-font-scale-override";

export function validFontScale(percent: number) {
  return (
    Number.isInteger(percent) &&
    percent >= fontScaleLimits.min &&
    percent <= fontScaleLimits.max
  );
}

// Apply before CSS resolves the first glyph. Do not fetch an uploaded typeface
// for every excerpt when the visitor asks to save data or reports a 2G link.
export const initializeReadingFonts = `(function(){try{var c=navigator.connection;if(c&&(c.saveData||c.effectiveType==='slow-2g'||c.effectiveType==='2g'))document.documentElement.dataset.systemReadingFonts='';}catch(e){}})();`;

export const initializeFontScale = `(function(){try{var p=Number(localStorage.getItem('${fontScaleKey}'));if(Number.isInteger(p)&&p>=${fontScaleLimits.min}&&p<=${fontScaleLimits.max})document.documentElement.style.setProperty('${fontScaleOverride}',String(p/100));}catch(e){}})();`;
