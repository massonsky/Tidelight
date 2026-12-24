#import <ScreenSaver/ScreenSaver.h>
#import <MetalKit/MetalKit.h>
#import <QuartzCore/QuartzCore.h>
#import "Frame.h"

@interface TidelightView : ScreenSaverView <MTKViewDelegate>
@end

@implementation TidelightView {
    MTKView *_canvas;
    id<MTLCommandQueue> _queue;
    id<MTLRenderPipelineState> _pipeline;
    id<MTLTexture> _cover;
    id<MTLSamplerState> _sampler;
    CFTimeInterval _started;
    BOOL _running;
    ScreenSaverDefaults *_preferences;
    NSPanel *_sheet;
    NSPopUpButton *_scene, *_palette;
}

- (instancetype)initWithFrame:(NSRect)frame isPreview:(BOOL)preview {
    self = [super initWithFrame:frame isPreview:preview];
    if (!self) return nil;
    self.animationTimeInterval = 1.0 / (preview ? 15 : 30);
    NSBundle *bundle = [NSBundle bundleForClass:[TidelightView class]];
    _preferences = [ScreenSaverDefaults defaultsForModuleWithName:bundle.bundleIdentifier];
    id<MTLDevice> device = MTLCreateSystemDefaultDevice();
    if (!device) return self;
    NSError *error = nil;
    NSURL *url = [bundle URLForResource:@"Scenes" withExtension:@"metallib"];
    if (!url) return self;
    id<MTLLibrary> library = [device newLibraryWithURL:url error:&error];
    if (!library) {
        NSLog(@"Tidelight Metal library unavailable: %@", error);
        return self;
    }
    MTLRenderPipelineDescriptor *desc = [MTLRenderPipelineDescriptor new];
    desc.vertexFunction = [library newFunctionWithName:@"tidelightVertex"];
    desc.fragmentFunction = [library newFunctionWithName:@"tidelightFragment"];
    if (!desc.vertexFunction || !desc.fragmentFunction) return self;
    desc.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;
    _pipeline = [device newRenderPipelineStateWithDescriptor:desc error:&error];
    if (!_pipeline) {
        NSLog(@"Tidelight Metal pipeline unavailable: %@", error);
        return self;
    }
    _queue = [device newCommandQueue];
    _cover = [device newTextureWithDescriptor:[MTLTextureDescriptor
        texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm width:1 height:1 mipmapped:NO]];
    uint32_t black = 0xff000000;
    [_cover replaceRegion:MTLRegionMake2D(0,0,1,1) mipmapLevel:0 withBytes:&black bytesPerRow:4];
    _sampler = [device newSamplerStateWithDescriptor:[MTLSamplerDescriptor new]];
    if (!_queue || !_cover || !_sampler) return self;
    _canvas = [[MTKView alloc] initWithFrame:self.bounds device:device];
    _canvas.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    _canvas.paused = YES;
    _canvas.enableSetNeedsDisplay = NO;
    _canvas.autoResizeDrawable = NO;
    _canvas.delegate = self;
    [self addSubview:_canvas];
    return self;
}

- (void)startAnimation {
    [super startAnimation];
    _started = CACurrentMediaTime();
    _running = YES;
    [self animateOneFrame];
}

- (void)stopAnimation {
    _running = NO;
    [_canvas releaseDrawables];
    [super stopAnimation];
}

- (void)animateOneFrame {
    if (!_running || !_canvas) return;
    NSSize size = self.bounds.size;
    if (size.width < 1 || size.height < 1) return;
    CGFloat edge = self.isPreview ? 384 : 1440;
    CGFloat scale = MIN(MAX(1, self.window.backingScaleFactor), edge / MAX(size.width, size.height));
    CGSize target = CGSizeMake(MAX(1, round(size.width * scale)), MAX(1, round(size.height * scale)));
    if (!CGSizeEqualToSize(_canvas.drawableSize, target)) _canvas.drawableSize = target;
    [_canvas draw];
}

- (void)mtkView:(MTKView *)view drawableSizeWillChange:(CGSize)size {}

- (void)drawInMTKView:(MTKView *)view {
    if (!_running) return;
    MTLRenderPassDescriptor *pass = view.currentRenderPassDescriptor;
    id<CAMetalDrawable> drawable = view.currentDrawable;
    if (!pass || !drawable) return;
    TLFrame frame = TLMakeFrame(drawable.texture.width, drawable.texture.height,
        CACurrentMediaTime() - _started, (int)[_preferences integerForKey:@"scene"],
        (int)[_preferences integerForKey:@"palette"]);
    id<MTLCommandBuffer> commands = [_queue commandBuffer];
    id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:pass];
    [encoder setRenderPipelineState:_pipeline];
    [encoder setFragmentBytes:&frame length:sizeof(frame) atIndex:0];
    [encoder setFragmentTexture:_cover atIndex:0];
    [encoder setFragmentSamplerState:_sampler atIndex:0];
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
    [encoder endEncoding];
    [commands presentDrawable:drawable];
    [commands commit];
}

- (void)drawRect:(NSRect)rect {
    if (!_canvas) {
        NSGradient *gradient = [[NSGradient alloc] initWithStartingColor:NSColor.blackColor
            endingColor:NSColor.systemTealColor];
        [gradient drawInRect:self.bounds angle:35];
    }
}

- (BOOL)hasConfigureSheet { return YES; }

- (NSPanel *)configureSheet {
    if (!_sheet) {
        _sheet = [[NSPanel alloc] initWithContentRect:NSMakeRect(0,0,330,162)
            styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        _sheet.title = @"Tidelight";
        _scene = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(104,106,206,28) pullsDown:NO];
        [_scene addItemsWithTitles:@[@"Automatic", @"Smoke", @"Nebula", @"Liquid Metal", @"Aurora",
            @"Singularity", @"Ocean", @"Plasma", @"Particles", @"Silk", @"Fractal", @"Vinyl"]];
        _palette = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(104,66,206,28) pullsDown:NO];
        [_palette addItemsWithTitles:@[@"Ocean", @"Gradient", @"Aurora", @"Sunset", @"Spectrum"]];
        for (NSPopUpButton *popup in @[_scene, _palette]) {
            NSTextField *label = [NSTextField labelWithString:popup == _scene ? @"Scene" : @"Palette"];
            label.frame = NSMakeRect(20, NSMinY(popup.frame)+5, 80, 20);
            [popup setAccessibilityLabel:label.stringValue];
            [_sheet.contentView addSubview:label];
            [_sheet.contentView addSubview:popup];
        }
        NSButton *save = [NSButton buttonWithTitle:@"OK" target:self action:@selector(save:)];
        NSButton *cancel = [NSButton buttonWithTitle:@"Cancel" target:self action:@selector(cancel:)];
        save.frame = NSMakeRect(226,14,84,32);
        cancel.frame = NSMakeRect(132,14,94,32);
        save.keyEquivalent = @"\r";
        cancel.keyEquivalent = @"\e";
        [_sheet.contentView addSubview:save];
        [_sheet.contentView addSubview:cancel];
    }
    for (NSPopUpButton *popup in @[_scene, _palette]) {
        NSInteger choice = [_preferences integerForKey:popup == _scene ? @"scene" : @"palette"];
        [popup selectItemAtIndex:choice >= 0 && choice < popup.numberOfItems ? choice : 0];
    }
    return _sheet;
}

- (void)save:(id)sender {
    [_preferences setInteger:_scene.indexOfSelectedItem forKey:@"scene"];
    [_preferences setInteger:_palette.indexOfSelectedItem forKey:@"palette"];
    [_preferences synchronize];
    [_sheet.sheetParent endSheet:_sheet returnCode:NSModalResponseOK];
}

- (void)cancel:(id)sender {
    [_sheet.sheetParent endSheet:_sheet returnCode:NSModalResponseCancel];
}
@end
