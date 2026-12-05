export function resolveNote(target: string, current: string, paths: string[]): string[];
export function noteLinks(text: string): string[];
export function searchNotes(notes: { path: string; text: string }[], query: string): { path: string; line: number; snippet: string }[];

export interface VaultLinkEdge {from:string;to:string;line:number}
export interface VaultUnresolved {target:string;line:number;wiki:boolean;reason:'ambiguous'|'missing';matches:string[];matchCount:number}
export interface VaultProjection {edges:VaultLinkEdge[];outgoing:Map<string,VaultLinkEdge[]>;incoming:Map<string,VaultLinkEdge[]>;unresolved:Map<string,VaultUnresolved[]>;degree:Map<string,number>;metadata:Map<string,VaultMetadata>;truncated:boolean;hasLinks:boolean;unresolvedCount:number}
export function buildVaultProjection(notes:{path:string;text:string}[],limit?:number):VaultProjection;
export function selectGraphSlice(paths:string[],projection:VaultProjection,options?:{center?:string;depth?:number;scope?:'local'|'all';query?:string;tag?:string;folder?:string;includeIsolated?:boolean;cap?:number;edgeCap?:number}):{nodes:{id:string;kind:string;label:string}[];edges:(VaultLinkEdge&{kind:string})[];totalNodes:number;totalEdges:number;truncated:boolean};

export interface VaultMetadata {tags:string[];aliases:string[];properties:{key:string;value:string}[];attachments:{target:string;line:number;embedded:boolean}[];headings:{level:number;title:string;line:number}[]}
export function noteMetadata(text:string):VaultMetadata;
export interface VaultRenamePlan {source:string;destination:string;newName:string;sourceText:string;changes:{path:string;originalPath:string;before:string;after:string;count:number}[];conflicts:number}
export function planNoteRename(notes:{path:string;text:string}[],source:string,newName:string):VaultRenamePlan;
