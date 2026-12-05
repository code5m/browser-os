export type BoundParameter =
  | {kind:'null'} | {kind:'bool';value:boolean}
  | {kind:'i64';value:string} | {kind:'f64';value:number}
  | {kind:'text';value:string};
export type ParameterRow={kind:BoundParameter['kind'];value:string};
export function parseBoundParameters(rows:ParameterRow[]):BoundParameter[];
