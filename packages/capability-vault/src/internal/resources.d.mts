export interface VaultCanvas {nodes:{id:string;type:'text'|'file'|'link'|'group';x:number;y:number;width:number;height:number;label:string;file:string}[];edges:{id:string;from:string;to:string;label:string}[];truncated:boolean}
export function resolveVaultResource(target:string,current:string,paths:string[]):string[];
export function parseVaultCanvas(text:string):VaultCanvas;
