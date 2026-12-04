let classifier;
self.onmessage=async({data})=>{try{
 if(!classifier){self.postMessage({status:'Loading advertising language model…'});const {pipeline,env}=await import('./vendor/transformers.js');env.allowLocalModels=true;env.allowRemoteModels=false;env.localModelPath='./models/';env.backends.onnx.wasm.numThreads=1;const vendorBase=new URL('./vendor/',self.location.href).href;env.backends.onnx.wasm.wasmPaths={mjs:vendorBase+'ort-wasm-simd-threaded.jsep.js',wasm:vendorBase+'ort-wasm-simd-threaded.jsep.wasm'};classifier=await pipeline('zero-shot-classification','mobilebert-uncased-mnli',{device:'wasm',dtype:'q8',progress_callback:p=>{if(p.status==='progress')self.postMessage({status:'Loading advertising model '+Math.round(p.progress||0)+'%'})}})}
 const labels=['advertising a product or service to the listener','discussing a topic without trying to sell something'];
 const result=await classifier(data.text,labels,{hypothesis_template:'This passage is {}.'});
 self.postMessage({score:result.scores[result.labels.indexOf(labels[0])]});
}catch(e){self.postMessage({error:String(e.message||e)})}};
