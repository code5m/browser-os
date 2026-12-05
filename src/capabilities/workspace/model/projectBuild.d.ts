export function projectBuildCommands(entries:readonly {name:string;is_dir:boolean}[],manifest:unknown,windows?:boolean):{tool:string;command:string;detail:string}[];
