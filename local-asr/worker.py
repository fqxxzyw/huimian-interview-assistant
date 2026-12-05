import sys, os, json, base64, pathlib
sys.stdin.reconfigure(encoding='utf-8');sys.stdout.reconfigure(encoding='utf-8')
root=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(root/'python'))
import numpy as np
import sherpa_onnx
model=root/'sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05'
def emit(event,**args):
 print(json.dumps({'event':event,**args},ensure_ascii=False),flush=True)
try:
 recognizer=sherpa_onnx.OnlineRecognizer.from_transducer(tokens=str(model/'tokens.txt'),encoder=str(model/'encoder.int8.onnx'),decoder=str(model/'decoder.onnx'),joiner=str(model/'joiner.int8.onnx'),num_threads=2,sample_rate=16000,enable_endpoint_detection=True,rule1_min_trailing_silence=1.0,rule2_min_trailing_silence=.65,rule3_min_utterance_length=12.0,modeling_unit='bpe',bpe_vocab=str(model/'bpe.model'),debug=False)
 streams={};last={};generations={}
 emit('ready')
 for line in sys.stdin:
  try:
   msg=json.loads(line);op=msg.get('op');source=msg.get('source')
   if op=='audio':
    if source not in ('system','microphone'):continue
    generation=msg.get('generation',0)
    if source not in streams:streams[source]=recognizer.create_stream()
    if generations.get(source)!=generation:
     recognizer.reset(streams[source]);last[source]='';generations[source]=generation
    stream=streams[source]
    raw=base64.b64decode(msg.get('data',''),validate=True)
    if len(raw)>16000 or len(raw)%2:continue
    samples=np.frombuffer(raw,dtype='<i2').astype(np.float32)/32768.0
    stream.accept_waveform(16000,samples)
    while recognizer.is_ready(stream):recognizer.decode_stream(stream)
    result=recognizer.get_result(stream)
    if result!=last.get(source,''):
     last[source]=result;emit('partial',source=source,text=result,generation=generation)
    if recognizer.is_endpoint(stream):
     if result:emit('final',source=source,text=result,generation=generation)
     recognizer.reset(stream);last[source]=''
   elif op=='reset':
    if source in streams:
     recognizer.reset(streams[source]);last[source]=''
   elif op=='stop':
    for name,stream in streams.items():
     stream.accept_waveform(16000,np.zeros(16000,dtype=np.float32));stream.input_finished()
     while recognizer.is_ready(stream):recognizer.decode_stream(stream)
     result=recognizer.get_result(stream)
     if result:emit('final',source=name,text=result,generation=generations.get(name,0))
    emit('stopped');break
  except Exception as e:emit('error',message=str(e))
except Exception as e:
 emit('error',message=str(e));sys.exit(1)
