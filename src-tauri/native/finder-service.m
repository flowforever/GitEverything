#import <AppKit/AppKit.h>

typedef void (*FolderHandler)(const char *);
static FolderHandler folderHandler;

@interface GEFinderService : NSObject
@end

@implementation GEFinderService
- (void)geOpenFolder:(NSPasteboard *)pasteboard
             userData:(NSString *)userData
                error:(NSString **)error {
    (void)userData;
    NSArray<NSURL *> *urls = [pasteboard readObjectsForClasses:@[[NSURL class]]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    NSURL *url = urls.firstObject;
    NSNumber *isDirectory = nil;
    if (urls.count != 1 || !url.isFileURL ||
        ![url getResourceValue:&isDirectory forKey:NSURLIsDirectoryKey error:NULL] ||
        !isDirectory.boolValue) {
        if (error) *error = @"Select one folder to open in GitEverything.";
        return;
    }

    const char *path = url.path.UTF8String;
    if (folderHandler && path) folderHandler(path);
}
@end

void ge_register_finder_service(FolderHandler handler) {
    // Do not register the stable product's Services handler in dev/upstream.
    if (![NSBundle.mainBundle.bundleIdentifier
        isEqualToString:@"io.github.flowforever.gitdesktop"]) return;
    folderHandler = handler;
    static GEFinderService *service;
    service = [[GEFinderService alloc] init];
    [NSApp setServicesProvider:service];
}
