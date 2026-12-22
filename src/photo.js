// Profile photo: pick from the gallery, cut a centred square and shrink it to 256×256 JPEG.
// The result (~20 KB) is saved as a data URL on the user's Firestore profile, so the free plan is enough
// (Firebase Storage needs the paid Blaze plan for new projects).
import * as ImagePicker from 'expo-image-picker';
import * as Manipulator from 'expo-image-manipulator';

const SIZE = 256;
const MAX_BYTES = 200 * 1024;

async function squareJpeg(asset) {
  const w = asset.width || SIZE;
  const h = asset.height || SIZE;
  const side = Math.min(w, h);
  const crop = { originX: Math.round((w - side) / 2), originY: Math.round((h - side) / 2), width: side, height: side };
  const save = { compress: 0.7, format: Manipulator.SaveFormat.JPEG, base64: true };

  // Newer expo-image-manipulator API (SDK 52+), with the older one as a fallback
  if (Manipulator.ImageManipulator?.manipulate) {
    const ctx = Manipulator.ImageManipulator.manipulate(asset.uri);
    ctx.crop(crop).resize({ width: SIZE, height: SIZE });
    const image = await ctx.renderAsync();
    return image.saveAsync(save);
  }
  return Manipulator.manipulateAsync(asset.uri, [{ crop }, { resize: { width: SIZE, height: SIZE } }], save);
}

// Returns { photo } | { canceled: true } | { error: 'permission' | 'failed' }
export async function pickProfilePhoto() {
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { error: 'permission' };
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
    if (res.canceled || !res.assets?.length) return { canceled: true };
    const out = await squareJpeg(res.assets[0]);
    const photo = `data:image/jpeg;base64,${out.base64}`;
    if (photo.length > MAX_BYTES) return { error: 'failed' };
    return { photo };
  } catch (e) {
    console.warn('Photo failed', e);
    return { error: 'failed' };
  }
}
