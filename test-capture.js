// Preload only in the isolated test server. No test reads or changes the user's clipboard.
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const createCapture=require('./capture');
let emitImage;
// Drain fixture events even while the simulated clipboard has no listener.
process.on('message',line=>emitImage?.(line));
require.cache[require.resolve('./capture')].exports=send=>createCapture(send,()=>{
    const child=new EventEmitter();
    child.stdout=new PassThrough();
    const write=line=>child.stdout.write(line+'\n');
    emitImage=write;
    child.kill=()=>{
        emitImage=null;
        child.stdout.end();
        child.emit('close');
    };
    write('ready');
    return child;
});
