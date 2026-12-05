export interface CodingFileIntent {root:string;path:string;relative:string;kind:'file'|'directory';serial:number}
export function codingFileIntentFor(entry:{path:string;is_dir:boolean},projectRoots?:string[]):Omit<CodingFileIntent,'serial'>;
export function requestCodingFileIntent(entry:{path:string;is_dir:boolean},projectRoots?:string[]):CodingFileIntent|null;
export function currentCodingFileIntent():CodingFileIntent|null;
export function finishCodingFileIntent(id:number):boolean;
export function subscribeCodingFileIntent(listener:(intent:CodingFileIntent|null)=>void):()=>void;
