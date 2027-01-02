import Foundation
import CoreGraphics
guard let pid=Int32(CommandLine.arguments[1]),
let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else {exit(1)}
let matching=windows.filter { w in
 guard let owner=w[kCGWindowOwnerPID as String] as? NSNumber,let layer=w[kCGWindowLayer as String] as? NSNumber,
 let bounds=w[kCGWindowBounds as String] as? [String:Any],let width=bounds["Width"] as? NSNumber,let height=bounds["Height"] as? NSNumber else{return false}
 return owner.int32Value==pid && layer.intValue==0 && width.doubleValue>200 && height.doubleValue>200
}
guard matching.count==1,let id=matching[0][kCGWindowNumber as String] as? NSNumber else{exit(1)}
print(id.uint32Value)
