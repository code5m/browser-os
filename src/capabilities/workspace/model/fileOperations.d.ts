type Entry={path:string;name:string;is_dir:boolean;size:number};
export const FILE_SELECTION_LIMIT:number;
export const TEXT_COPY_LIMIT:number;
export const FILE_COPY_LIMIT:number;
export function planFilePaste(entries:readonly Entry[],destination:string,mode:'copy'|'cut'):{entry:Entry;target:string}[];
export function sameListedEntry(expected:Entry,row:Entry|undefined):boolean;
export function planFileDelete(entries:readonly Entry[]):Entry[];
