import type { ImageElement } from '../../lib/postDocument'
import type { PickedImage } from '../../pages/carousel-creator/components/ImagePicker'
/** Replace source only. Preserve frame, crop, focus, rotation, fit and effects. */
export function imageReplacement(asset:PickedImage):Partial<ImageElement> {
  return {source:{kind:'asset',assetId:asset.assetId,url:asset.url},alt:asset.name}
}
