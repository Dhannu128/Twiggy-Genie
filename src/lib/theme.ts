/** Runs in the page's head, before anything is painted, so a saved light theme never flashes dark first. */
export const RESTORE_THEME = `try{const t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch{}`;
