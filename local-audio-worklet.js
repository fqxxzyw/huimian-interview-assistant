class LocalSpeechProcessor extends AudioWorkletProcessor{
 constructor(){super();this.sum=0;this.count=0;this.phase=0;this.chunk=[]}
 process(inputs){let channels=inputs[0];if(!channels||!channels.length)return true;let n=channels[0].length;for(let i=0;i<n;i++){let x=0;for(let c=0;c<channels.length;c++)x+=channels[c][i]||0;x/=channels.length;this.sum+=x;this.count++;this.phase+=16000;if(this.phase>=sampleRate){this.phase-=sampleRate;let value=Math.max(-1,Math.min(1,this.sum/this.count));this.chunk.push(value<0?Math.round(value*32768):Math.round(value*32767));this.sum=0;this.count=0;if(this.chunk.length>=3200){let pcm=Int16Array.from(this.chunk);this.chunk=[];this.port.postMessage(pcm.buffer,[pcm.buffer])}}}return true}
}
registerProcessor('local-speech-processor',LocalSpeechProcessor);
