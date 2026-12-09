// Prints the DST interval produced by the legacy hc_israelDst (copied verbatim) for 2022-2035.
function hc_israelDst(y,m,d){
    const dt=new Date(y,m-1,d);
    const apr2=new Date(y,3,2);
    const fBack=((apr2.getDay()-5)%7+7)%7||7;
    const dstStart=new Date(y,3,2-fBack);
    const oct1=new Date(y,9,1);
    const sBack=((oct1.getDay()-0)%7+7)%7||7;
    const dstEnd=new Date(y,9,1-sBack);
    return dt>=dstStart && dt<dstEnd;
}
const out = {};
for (let y = 2022; y <= 2035; y++) {
  let start=null, end=null, prev=false;
  for (let t = new Date(y,0,1); t.getFullYear()===y; t.setDate(t.getDate()+1)) {
    const v = hc_israelDst(t.getFullYear(), t.getMonth()+1, t.getDate());
    if (v && !prev) start = t.toISOString().slice(0,10);
    if (!v && prev) end = t.toISOString().slice(0,10);
    prev = v;
  }
  out[y] = [start, end];
}
require('fs').writeFileSync('code_dst.json', JSON.stringify(out));
console.log(JSON.stringify(out));
