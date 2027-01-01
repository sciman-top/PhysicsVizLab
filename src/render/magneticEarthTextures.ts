/**
 * Real NASA Blue Marble Next Generation 2K satellite Earth texture pack
 * (albedo + topography normal map + ocean roughness map + satellite clouds),
 * imported via Vite `?url` so both `dist/` PWA and `deliverables/` offline single-file HTML
 * render photorealistic Earth with zero external network requests.
 */
import {
  CanvasTexture,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from 'three';
import earthAlbedoUrl from '../assets/earth/earth-albedo.webp?url';
import earthNormalUrl from '../assets/earth/earth-normal.webp?url';
import earthSpecularUrl from '../assets/earth/earth-specular.webp?url';
import earthCloudsUrl from '../assets/earth/earth-clouds.webp?url';
import { resolveOfflineImageUrl } from './ThreeSceneHost';

export interface EarthTexturePack {
  albedo: Texture;
  normal: Texture;
  roughness: Texture;
  clouds: Texture;
  dispose: () => void;
}

/**
 * Invert NASA ocean specular mask (ocean=white, land=black) into a PBR roughness map
 * (ocean=glossy ~0.28, land=matte ~0.88) so studio IBL reflects realistically off oceans
 * while continents remain crisp matte terrain.
 */
function buildRoughnessFromSpecularImage(img: HTMLImageElement): CanvasTexture {
  const w = img.naturalWidth || 512;
  const h = img.naturalHeight || 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      // spec = 255 (ocean) -> rough ~143 (0.56); spec = 0 (land) -> rough ~240 (0.94)
      // Preserves realistic orbital ocean-vs-land contrast without plastic-ball glare
      const spec = px[i] ?? 0;
      const rough = Math.round(240 - (spec / 255) * 97);
      px[i] = rough;
      px[i + 1] = rough;
      px[i + 2] = rough;
      px[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createEarthTexturePack(onRoughnessReady?: (tex: Texture) => void): EarthTexturePack {
  const loader = new TextureLoader();

  const albedo = loader.load(resolveOfflineImageUrl(earthAlbedoUrl));
  albedo.colorSpace = SRGBColorSpace;
  albedo.wrapS = RepeatWrapping;

  const normal = loader.load(resolveOfflineImageUrl(earthNormalUrl));
  normal.wrapS = RepeatWrapping;

  const clouds = loader.load(resolveOfflineImageUrl(earthCloudsUrl));
  clouds.colorSpace = SRGBColorSpace;
  clouds.wrapS = RepeatWrapping;

  // Placeholder neutral roughness until specular image decodes (<10ms)
  const fallbackCanvas = document.createElement('canvas');
  fallbackCanvas.width = 4;
  fallbackCanvas.height = 4;
  const fctx = fallbackCanvas.getContext('2d');
  if (fctx) {
    fctx.fillStyle = 'rgb(160, 160, 160)';
    fctx.fillRect(0, 0, 4, 4);
  }
  let roughness: Texture = new CanvasTexture(fallbackCanvas);
  roughness.wrapS = RepeatWrapping;
  let disposed = false;

  const specImg = new Image();
  specImg.onload = () => {
    if (disposed) return;
    const converted = buildRoughnessFromSpecularImage(specImg);
    roughness.dispose();
    roughness = converted;
    onRoughnessReady?.(converted);
  };
  specImg.src = resolveOfflineImageUrl(earthSpecularUrl);

  return {
    albedo,
    normal,
    roughness,
    clouds,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      specImg.onload = null;
      specImg.onerror = null;
      albedo.dispose();
      normal.dispose();
      roughness.dispose();
      clouds.dispose();
    },
  };
}
