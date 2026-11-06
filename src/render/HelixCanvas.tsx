import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createHelixLine, disposeObject, type HelixConfig } from './helix';

type Props = { sliderP: number; activeSegment: 'AP' | 'BP' | 'AB' | 'NONE'; onStatus: (status: string) => void };
const config: HelixConfig = { length: 7, radius: 1.25, turns: 14, samples: 700 };

export function HelixCanvas({ sliderP, activeSegment, onStatus }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{ scene: THREE.Scene; renderer: THREE.WebGLRenderer; active: THREE.Line; root: THREE.Group; camera: THREE.PerspectiveCamera; raf: number } | null>(null);
  useEffect(() => {
    const host = hostRef.current; if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
    catch (error) { onStatus(`WebGL2 ERROR: ${error instanceof Error ? error.message : String(error)}`); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.setClearColor(0x08111f, 1); host.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100); camera.position.set(0, 4.5, 9.5); camera.lookAt(0, 0, 0);
    scene.add(new THREE.AmbientLight(0xffffff, 1.8)); const root = new THREE.Group(); scene.add(root);
    root.add(createHelixLine(config));
    const active = createHelixLine(config, 0, 0.01); (active.material as THREE.LineBasicMaterial).color.set(0xf06473); root.add(active);
    const support = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 7.5, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x46566f, transparent: true, opacity: 0.13, side: THREE.DoubleSide })); support.rotation.z = Math.PI / 2; root.add(support);
    const resize = () => { const width = host.clientWidth || 640; const height = host.clientHeight || 300; camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height, false); };
    const animate = () => { if (!stateRef.current) return; renderer.render(scene, camera); stateRef.current.raf = requestAnimationFrame(animate); };
    resize(); window.addEventListener('resize', resize); stateRef.current = { scene, renderer, active, root, camera, raf: 0 }; onStatus(`WebGL2 READY · ${renderer.capabilities.maxTextures} textures`); animate();
    return () => { window.removeEventListener('resize', resize); if (stateRef.current?.raf) cancelAnimationFrame(stateRef.current.raf); disposeObject(root); renderer.dispose(); renderer.domElement.remove(); stateRef.current = null; };
  }, [onStatus]);
  useEffect(() => {
    const state = stateRef.current; if (!state) return;
    const start = activeSegment === 'BP' ? sliderP : 0; const end = activeSegment === 'NONE' ? start : activeSegment === 'AB' ? 1 : activeSegment === 'AP' ? sliderP : 1;
    const replacement = createHelixLine(config, Math.min(start, end), Math.max(start, end)); (replacement.material as THREE.LineBasicMaterial).color.set(0xf06473);
    const old = state.active; old.parent?.remove(old); disposeObject(old); state.scene.children.find((child) => child.type === 'Group')?.add(replacement); state.active = replacement;
  }, [sliderP, activeSegment]);
  const resetCamera = () => { const state = stateRef.current; if (!state) return; state.root.rotation.set(0, 0, 0); state.camera.position.set(0, 4.5, 9.5); state.camera.lookAt(0, 0, 0); };
  return <div className="webgl-wrap"><div ref={hostRef} className="webgl-panel" data-testid="webgl-panel" aria-label="程序化三维螺旋样机" onPointerDown={(event) => { const state = stateRef.current; if (!state) return; const startX = event.clientX; const startY = event.clientY; const startRotY = state.root.rotation.y; const startRotZ = state.root.rotation.z; const move = (next: PointerEvent) => { state.root.rotation.y = startRotY + (next.clientX - startX) * 0.01; state.root.rotation.z = startRotZ + (next.clientY - startY) * 0.006; }; const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); }} /><button type="button" className="camera-reset" onClick={resetCamera}>复位视角</button></div>;
}
