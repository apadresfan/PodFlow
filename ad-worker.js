let classifier;
self.onmessage=async({data})=>{try{
 if(!classifier){self.postMessage({status:'Loading advertising language model…'});const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');env.allowLocalModels=false;env.backends.onnx.wasm.numThreads=1;classifier=await pipeline('zero-shot-classification','Xenova/mobilebert-uncased-mnli',{device:'wasm',dtype:'q8'})}
 const labels=['a paid advertisement or promotional sales pitch','the regular editorial content of a podcast'];
 const result=await classifier(data.text,labels,{hypothesis_template:'This passage is {}.'});
 self.postMessage({score:result.scores[result.labels.indexOf(labels[0])]});
}catch(e){self.postMessage({error:String(e.message||e)})}};
