// Makes the iPhone build's episode download report why reading the downloaded file failed, and
// retry through the Filesystem plugin (decoding the file in slices, not through a data: URL) when the web view cannot fetch the cached file by URL.
// The website's app.js is never changed. The patch must match exactly once, so drift fails the build.
const marker="const res=await fetch(c.convertFileSrc(dest.uri));if(!res.ok)throw Error('Native recording could not be read');\n const blob=await res.blob();if(blob.size!==stat.size)throw Error('Native recording size mismatch');";
const replacement=
"let blob;\n"+
" try{const res=await fetch(c.convertFileSrc(dest.uri));if(!res.ok)throw Error('HTTP '+res.status);blob=await res.blob()}\n"+
" catch(readError){const why=readError?.message||String(readError);\n"+
"  try{const file=await fs.readFile({path,directory:'CACHE'});let raw=typeof file?.data==='string'?file.data:'';raw=raw.replace(/^data:[^,]*,/,'');if(!raw)throw Error('no data returned');\n"+
"   const parts=[];for(let i=0;i<raw.length;i+=262144){const bin=atob(raw.slice(i,i+262144));const bytes=new Uint8Array(bin.length);for(let k=0;k<bin.length;k++)bytes[k]=bin.charCodeAt(k);parts.push(bytes)}\n"+
"   blob=new Blob(parts,{type:'audio/mpeg'})}\n"+
"  catch(fallbackError){throw Error('Native recording could not be read ('+why+'; fallback: '+(fallbackError?.message||fallbackError)+')')}}\n"+
" if(blob.size!==stat.size)throw Error('Native recording size mismatch');";
export function patchDownload(js){
 const hits=js.split(marker).length-1;
 if(hits!==1)throw Error('Native download patch matched '+hits+' times; review native/download-patch.mjs.');
 return js.replace(marker,()=>replacement);
}
