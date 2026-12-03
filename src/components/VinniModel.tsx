import React, { useEffect, useRef } from 'react';
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createCanvasRenderer } from './vinniCanvasRenderer';
import type { VinniEmotionDefinition } from '../utils/vinniEmotions100';

type Props = { studio: boolean; expression: VinniEmotionDefinition; calm: boolean; greeting: boolean; blink: boolean; speak: boolean; yaw: number; onReady: (ready: boolean) => void };

function paintFace(ctx: CanvasRenderingContext2D, expression: VinniEmotionDefinition, blink: boolean, speak: boolean) {
  ctx.clearRect(0,0,320,192);
  ctx.strokeStyle = ctx.fillStyle = '#86f7ff';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.shadowColor = '#24bffa';
  ctx.shadowBlur = 9;
  for (const x of [91,229]) {
    const eye = expression.eyeVariant;
    ctx.beginPath();
    if (blink || /arc|smile|rest/.test(eye)) {
      ctx.moveTo(x-15,80);
      ctx.quadraticCurveTo(x, blink ? 82 : 54,x+15,80);
      ctx.stroke();
    } else if (eye === 'caring_heart') {
      ctx.moveTo(x,92);
      ctx.bezierCurveTo(x-38,64,x-9,48,x,67);
      ctx.bezierCurveTo(x+10,48,x+38,64,x,92);
      ctx.fill();
    } else if (eye === 'star_sparkle') {
      for (let i=0; i<10; i++) {
        const angle=i*Math.PI/5-Math.PI/2, radius=i%2 ? 10 : 24;
        const px=x+Math.cos(angle)*radius, py=76+Math.sin(angle)*radius;
        if (i===0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
      }
      ctx.closePath();ctx.fill();
    } else {
      ctx.ellipse(x,75, /wide|shine/.test(eye) ? 17 : 12, /half|narrow/.test(eye) ? 7 : 23,0,0,Math.PI*2);
      ctx.fill();
    }
  }
  ctx.beginPath();
  const mouth = expression.mouthVariant;
  if (speak || /open|oval|_o$/.test(mouth)) {
    ctx.ellipse(160,129,15,12,0,0,Math.PI*2);
  } else {
    ctx.moveTo(132,123);
    ctx.quadraticCurveTo(160,/line/.test(mouth) ? 124 : 155,188,123);
  }
  ctx.stroke();
}

export default function VinniModel(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const el = host.current!;
    let gpu: T.WebGLRenderer | undefined;
    try {
      gpu = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
      gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
      gpu.setClearColor(0,0);
    } catch { /* Software rendering uses the same scene, camera and expression rig. */ }
    const renderer = gpu || createCanvasRenderer();
    el.appendChild(renderer.domElement);
    const scene = new T.Scene();
    let reflections: T.WebGLRenderTarget | undefined;
    if (gpu && latest.current.studio) {
      const room = new RoomEnvironment();
      const pmrem = new T.PMREMGenerator(gpu);
      reflections = pmrem.fromScene(room, .04);
      scene.environment = reflections.texture;
      scene.environmentIntensity = .74;
      gpu.toneMapping = T.ACESFilmicToneMapping;
      room.dispose();
      pmrem.dispose();
    }
    const camera = new T.PerspectiveCamera(29,1,0.1,50);
    camera.position.set(0,.35,7.8);
    camera.lookAt(0,.06,0);
    scene.add(new T.HemisphereLight(0xf9ffff,0x829dc0,2.4));
    for (const [x,y,z,power] of [[-3,5,4,3.8],[3,2,-2,3]]) {
      const light = new T.DirectionalLight(0xffffff,power);
      light.position.set(x,y,z);
      scene.add(light);
    }
    const root = new T.Group(); scene.add(root);
    const head = new T.Group(); head.position.y=.69; root.add(head);
    const pearl = new T.MeshPhysicalMaterial({color:0xd9e6ef,metalness:.17,roughness:.32,clearcoat:.7,clearcoatRoughness:.22});
    const blue = new T.MeshStandardMaterial({color:0x2257b1,metalness:.35,roughness:.25});
    const glass = new T.MeshPhysicalMaterial({color:0x071626,metalness:.24,roughness:.22,clearcoat:.9,clearcoatRoughness:.15});
    const glow = new T.MeshStandardMaterial({color:0x71edff,emissive:0x168ef2,emissiveIntensity:.55});
    function part(parent:T.Group,geometry:T.BufferGeometry,material:T.Material,x:number,y:number,z:number) {
      const mesh=new T.Mesh(geometry,material); mesh.position.set(x,y,z); parent.add(mesh); return mesh;
    }
    function box(parent:T.Group,w:number,h:number,d:number,r:number,m:T.Material,x:number,y:number,z:number) {
      return part(parent,new RoundedBoxGeometry(w,h,d,gpu ? 5 : 2,r),m,x,y,z);
    }
    function oval(parent:T.Group,w:number,h:number,d:number,m:T.Material,x:number,y:number,z:number) {
      const mesh=part(parent,new T.SphereGeometry(1,gpu ? 32 : 12,gpu ? 24 : 8),m,x,y,z); mesh.scale.set(w,h,d); return mesh;
    }
    const alloy = new T.MeshStandardMaterial({color:0x667d91,metalness:.78,roughness:.34});
    const gasket = new T.MeshStandardMaterial({color:0x1c3143,roughness:.82});
    // A recessed visor gasket, ear pivots and rear cooling grille remain visible as the robot turns.
    box(head,1.81,1.12,.33,.23,gasket,0,0,.43);
    box(head,1.02,.58,.10,.045,alloy,0,0,-.58);
    for (let slot = -2; slot <= 2; slot++) {
      box(head,.72,.034,.03,.013,gasket,0,slot*.077,-.639);
    }
    box(head,1.98,1.32,1.19,.44,pearl,0,0,0);
    box(head,1.74,1.04,.38,.18,blue,0,0,.47);
    box(head,1.64,.94,.33,.15,glass,0,0,.55);
    for(const side of [-1,1]) {
      oval(head,.145,.32,.31,blue,side*.95,0,-.02);
      oval(head,.085,.24,.25,alloy,side*1.04,0,-.02);
      oval(head,.07,.17,.17,glow,side*1.065,0,-.02);
    }
    box(head,.085,.29,.085,.035,blue,.38,.73,-.03);
    oval(head,.115,.115,.115,glow,.38,.92,-.03);
    const face=document.createElement('canvas'); face.width=320; face.height=192;
    const ctx=face.getContext('2d')!;
    const texture=new T.CanvasTexture(face); texture.colorSpace=T.SRGBColorSpace;
    part(head,new T.PlaneGeometry(1.43,.86),new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false}),0,.01,.721);
    for (const y of [-.04,-.10,-.16]) {
      part(root,new T.CylinderGeometry(.31,.31,.05,20),alloy,0,y,0);
    }
    oval(root,.66,.68,.49,pearl,0,-.57,0);
    oval(root,.33,.31,.11,blue,0,-.52,.40);
    const heart=new T.Shape();
    heart.moveTo(0,-.13); heart.bezierCurveTo(-.31,.04,-.12,.24,0,.09); heart.bezierCurveTo(.12,.24,.31,.04,0,-.13);
    part(root,new T.ExtrudeGeometry(heart,{depth:.025,bevelThickness:.012,bevelSize:.014,bevelSegments:3}),glow,0,-.54,.51);
    const arms=[-1,1].map(side=>{
      const joint=new T.Group(); joint.position.set(side*.61,-.31,0);root.add(joint);
      oval(joint,.21,.21,.23,blue,0,0,0);
      oval(joint,.195,.38,.225,pearl,0,-.30,.015);
      const elbow = new T.Group();
      elbow.position.set(0,-.48,.02);
      joint.add(elbow);
      oval(elbow,.15,.20,.16,blue,0,-.13,.04);
      oval(root,.26,.23,.36,blue,side*.34,-1.23,.09);
      oval(root,.25,.07,.35,gasket,side*.34,-1.415,.105);
      oval(elbow,.15,.13,.16,pearl,0,-.265,.07);
      return { shoulder: joint, elbow };
    });
    let frame=0, visible=true, last=0, faceKey='';
    function draw(now:number) {
      if(!visible || document.hidden) return;
      frame=requestAnimationFrame(draw);
      const elapsed = now - last;
      if (elapsed < (gpu ? 1000 / 40 : 90)) return;
      last = now;
      const {expression:e, calm, greeting, blink, speak, yaw} = latest.current;
      const t = calm ? 0 : now / 1000;
      const speakingFrame = speak && !calm && Math.sin(t * 11) > -.2;
      const key = [e.code, blink, speakingFrame].join('/');
      if (key !== faceKey) {
        paintFace(ctx, e, blink, speakingFrame);
        texture.needsUpdate = true;
        faceKey = key;
      }

      // Ease toward each pose using elapsed time so a slower renderer keeps the same timing.
      const blend = calm ? 1 : 1 - Math.exp(-Math.min(elapsed, 100) * .009);
      const ease = (value:number, target:number) => T.MathUtils.lerp(value, target, blend);
      const pattern = e.motionPattern;
      const breath = Math.sin(t * 1.65);
      const waving = greeting || pattern === 'wave_greeting';
      const bouncing = pattern === 'joy_bounce' || pattern === 'celebrate_hop';
      const lift = bouncing ? .13 * Math.sin(t * 4.2) : breath * .028;
      root.position.y = ease(root.position.y, lift);
      root.rotation.y = ease(root.rotation.y, yaw + breath * .045);
      root.rotation.z = ease(root.rotation.z, pattern === 'warm_sway' ? breath * .085 : 0);
      head.rotation.z = ease(head.rotation.z, T.MathUtils.degToRad(e.headTiltDeg) + (waving ? -.09 : 0));
      head.rotation.x = ease(head.rotation.x, pattern === 'gentle_nod' ? .13 * Math.sin(t * 3) : pattern === 'attentive_lean' ? .12 : breath * .025);
      const reach = pattern === 'stretch_up' ? 1.8 : 0;
      arms.forEach(({shoulder, elbow}, index) => {
        const side = index ? 1 : -1;
        const angle = index ? e.rightArmAngleDeg : e.leftArmAngleDeg;
        const wave = waving && index === 1;
        const shoulderAngle = wave ? 1.95 : .18 + Math.abs(angle) * Math.PI / 180 + reach;
        shoulder.rotation.z = ease(shoulder.rotation.z, side * shoulderAngle);
        elbow.rotation.z = ease(elbow.rotation.z, side * (wave ? .65 + .40 * Math.sin(t * 7) : .12));
        shoulder.rotation.x = ease(shoulder.rotation.x, wave ? -.40 : -.10);
      });
      glow.color.set(e.chestGlowColor);
      renderer.render(scene,camera);
    }
    const restart=()=>{cancelAnimationFrame(frame);draw(performance.now());};
    const resize=new ResizeObserver(()=>{const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();restart();});
    resize.observe(el);
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;restart();});observer.observe(el);
    document.addEventListener('visibilitychange',restart);
    const lost=()=>latest.current.onReady(false);
    renderer.domElement.addEventListener('webglcontextlost',lost);
    latest.current.onReady(true);restart();
    return ()=>{cancelAnimationFrame(frame);observer.disconnect();resize.disconnect();document.removeEventListener('visibilitychange',restart);
      renderer.domElement.removeEventListener('webglcontextlost',lost);
      scene.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();obj.material.dispose();}});
      reflections?.dispose();texture.dispose();gpu?.dispose();gpu?.forceContextLoss();renderer.domElement.remove();};
  },[]);
  return <div ref={host} aria-hidden="true" className="vinni-model absolute inset-0 pointer-events-none" />;
}
