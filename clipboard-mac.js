// Run by osascript on a Mac host only.
ObjC.import('AppKit');
ObjC.bindFunction('getppid',['int',[]]);
function run() {
    const parent=$.getppid();
    const board=$.NSPasteboard.generalPasteboard;
    const output=$.NSFileHandle.fileHandleWithStandardOutput;
    function write(line) {
        output.writeData($(line+'\n').dataUsingEncoding($.NSUTF8StringEncoding));
    }
    let previous=board.changeCount;
    write('ready');
    while ($.getppid()===parent) {
        delay(.22);
        if (previous===board.changeCount) continue;
        previous=board.changeCount;
        const pool=$.NSAutoreleasePool.alloc.init;
        try {
            let png=board.dataForType($('public.png'));
            if (!png || !png.length) {
                const tiff=board.dataForType($('public.tiff'));
                if (!tiff || !tiff.length) continue;
                png=$.NSBitmapImageRep.imageRepWithData(tiff).representationUsingTypeProperties(4,$({}));
            }
            if (!png || !png.length || png.length>24*1024*1024) write('skipped');
            else write(ObjC.unwrap(png.base64EncodedStringWithOptions(0)));
        } catch (_) { write('skipped'); }
        finally { pool.drain; }
    }
}
