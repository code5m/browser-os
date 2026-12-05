// Ephemeral typed values for one explicitly reviewed driver request.
// SQL text and values remain independent.
const bytes=value=>new TextEncoder().encode(value).length;
export function parseBoundParameters(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>64)throw Error('请输入 1–64 个参数');
  let total=0;
  return rows.map(row=>{
    const {kind,value}=row;let bound,size=0;
    if(kind==='null'){bound={kind};size=1;}
    else if(kind==='bool'){
      if(value!=='true'&&value!=='false')throw Error('请选择布尔值');
      bound={kind,value:value==='true'};size=1;
    }else if(kind==='i64'){
      if(typeof value!=='string'||!/^[-+]?\d{1,19}$/.test(value))throw Error('请输入有符号 64 位整数');
      const integer=BigInt(value);
      if(integer<-(1n<<63n)||integer>(1n<<63n)-1n)throw Error('整数超出 64 位范围');
      bound={kind,value:integer.toString()};size=8;
    }else if(kind==='f64'){
      if(typeof value!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)||!Number.isFinite(Number(value)))throw Error('请输入有限浮点数');
      bound={kind,value:Number(value)};size=8;
    }else if(kind==='text'){
      if(typeof value!=='string'||bytes(value)>16384)throw Error('文本参数最多 16 KiB');
      bound={kind,value};size=bytes(value);
    }else throw Error('不支持的参数类型');
    total+=size;if(total>65536)throw Error('参数总大小最多 64 KiB');
    return bound;
  });
}
