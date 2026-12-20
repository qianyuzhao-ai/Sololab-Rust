// Encode only user-requested recordings. The receiver, decoder and encoder
// run on a dedicated blocking task, never on AppKit or CEF's IO thread.
#import <AVFoundation/AVFoundation.h>
#import <ImageIO/ImageIO.h>

using NextFrame = const unsigned char *(*)(void *, size_t *, int64_t *);

// The pixel-buffer adaptor is available across the full macOS 13+ target.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
extern "C" bool chromium_write_video(const char *path, void *context, NextFrame next) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
        AVAssetWriter *writer = [AVAssetWriter assetWriterWithURL:url fileType:AVFileTypeMPEG4 error:nil];
        if (!writer) return false;
        AVAssetWriterInput *input = nil;
        AVAssetWriterInputPixelBufferAdaptor *adaptor = nil;
        size_t width = 0, height = 0, count = 0;
        int64_t last = 0;
        for (;;) {
            @autoreleasepool {
                size_t len = 0;
                int64_t ms = 0;
                auto bytes = next(context, &len, &ms);
                if (!bytes) break;
                if (writer.status == AVAssetWriterStatusFailed) return false;
                if (input && !input.readyForMoreMediaData) continue;
                NSData *data = [NSData dataWithBytes:bytes length:len];
                CGImageSourceRef src = CGImageSourceCreateWithData((__bridge CFDataRef)data, nullptr);
                if (!src) continue;
                CGImageRef image = CGImageSourceCreateImageAtIndex(src, 0, nullptr);
                CFRelease(src);
                if (!image) continue;
                if (!input) {
                    double scale = fmin(1., fmin(1920. / CGImageGetWidth(image), 1920. / CGImageGetHeight(image)));
                    width = MAX(2, (size_t)(scale * CGImageGetWidth(image)) & ~1UL);
                    height = MAX(2, (size_t)(scale * CGImageGetHeight(image)) & ~1UL);
                    NSDictionary *settings = @{AVVideoCodecKey:AVVideoCodecTypeH264,
                        AVVideoWidthKey:@(width), AVVideoHeightKey:@(height)};
                    input = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:settings];
                    input.expectsMediaDataInRealTime = YES;
                    NSDictionary *attrs = @{(id)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA),
                        (id)kCVPixelBufferWidthKey:@(width), (id)kCVPixelBufferHeightKey:@(height),
                        (id)kCVPixelBufferCGBitmapContextCompatibilityKey:@YES};
                    adaptor = [AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:input
                        sourcePixelBufferAttributes:attrs];
                    if (![writer canAddInput:input]) { CGImageRelease(image); return false; }
                    [writer addInput:input];
                    if (![writer startWriting]) { CGImageRelease(image); return false; }
                    [writer startSessionAtSourceTime:kCMTimeZero];
                }
                CVPixelBufferRef buffer = nullptr;
                if (!adaptor.pixelBufferPool ||
                    CVPixelBufferPoolCreatePixelBuffer(nullptr, adaptor.pixelBufferPool, &buffer) != kCVReturnSuccess) {
                    CGImageRelease(image);
                    continue;
                }
                CVPixelBufferLockBaseAddress(buffer, 0);
                CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
                CGContextRef bitmap = CGBitmapContextCreate(CVPixelBufferGetBaseAddress(buffer), width, height, 8,
                    CVPixelBufferGetBytesPerRow(buffer), space, kCGBitmapByteOrder32Little | (uint32_t)kCGImageAlphaPremultipliedFirst);
                CGColorSpaceRelease(space);
                if (bitmap) {
                    double w = CGImageGetWidth(image), h = CGImageGetHeight(image);
                    double scale = fmin(width / w, height / h);
                    CGContextSetRGBFillColor(bitmap, 0, 0, 0, 1);
                    CGContextFillRect(bitmap, CGRectMake(0, 0, width, height));
                    CGContextDrawImage(bitmap, CGRectMake((width-w*scale)/2, (height-h*scale)/2, w*scale, h*scale), image);
                    CGContextRelease(bitmap);
                }
                CGImageRelease(image);
                CVPixelBufferUnlockBaseAddress(buffer, 0);
                if (bitmap && [adaptor appendPixelBuffer:buffer withPresentationTime:CMTimeMake(ms, 1000)]) {
                    last = ms;
                    ++count;
                }
                CVPixelBufferRelease(buffer);
            }
        }
        if (!count) { [writer cancelWriting]; return false; }
        [input markAsFinished];
        [writer endSessionAtSourceTime:CMTimeMake(last + 125, 1000)];
        dispatch_semaphore_t finished = dispatch_semaphore_create(0);
        [writer finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(finished); }];
        return !dispatch_semaphore_wait(finished, dispatch_time(DISPATCH_TIME_NOW, 15 * NSEC_PER_SEC)) &&
            writer.status == AVAssetWriterStatusCompleted;
    }
}
#pragma clang diagnostic pop
