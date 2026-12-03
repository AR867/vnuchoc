import * as T from 'three';

// Project the same mesh into a 2D canvas when the device has no WebGL context.
export function createCanvasRenderer() {
  const domElement = document.createElement('canvas');
  const ctx = domElement.getContext('2d')!;
  const projection = new T.Matrix4(), point = new T.Vector3(), normal = new T.Vector3();
  const normals = new T.Matrix3(), light = new T.Vector3(-.4,.8,1).normalize();
  type Vertex = { x:number; y:number; z:number; light:number };
  type Face = { a:Vertex; b:Vertex; c:Vertex; z:number; color:string };
  function render(scene:T.Scene,camera:T.Camera) {
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    const w=domElement.width,h=domElement.height;
    const faces:Face[]=[];
    let display:(()=>void)|undefined;
    let displayZ=0;
    scene.traverse(mesh=>{
      if(!(mesh instanceof T.Mesh))return;
      const geometry=mesh.geometry, mat=mesh.material;
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      normals.getNormalMatrix(mesh.matrixWorld);
      const vertices:Vertex[]=[];
      const positions=geometry.attributes.position;
      for(let i=0;i<positions.count;i++){
        point.fromBufferAttribute(positions,i).applyMatrix4(projection);
        normal.fromBufferAttribute(geometry.attributes.normal,i).applyMatrix3(normals).normalize();
        vertices.push({x:(point.x+1)*w/2,y:(1-point.y)*h/2,z:point.z,light:.48+.52*Math.max(0,normal.dot(light))});
      }
      const colors=mat.color.clone().convertLinearToSRGB();
      const index=geometry.index, count=index?.count ?? vertices.length;
      for(let i=0;i<count;i+=3){
        const a=vertices[index?index.getX(i):i],b=vertices[index?index.getX(i+1):i+1],c=vertices[index?index.getX(i+2):i+2];
        if((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>=0)continue;
        if(mat.map){
          const [tl,tr,bl]=vertices;
          displayZ=(tl.z+tr.z+bl.z)/3;
          display=()=>{const img=mat.map.image;ctx.save();ctx.transform((tr.x-tl.x)/img.width,(tr.y-tl.y)/img.width,(bl.x-tl.x)/img.height,(bl.y-tl.y)/img.height,tl.x,tl.y);ctx.drawImage(img,0,0);ctx.restore();};
          break;
        }
        const shade=(a.light+b.light+c.light)*85;
        faces.push({a,b,c,z:(a.z+b.z+c.z)/3,color:'rgb('+Math.round(colors.r*shade)+','+Math.round(colors.g*shade)+','+Math.round(colors.b*shade)+')'});
      }
    });
    faces.sort((a,b)=>b.z-a.z);
    ctx.clearRect(0,0,w,h);ctx.lineWidth=.65;ctx.lineJoin='round';
    for(const f of faces){
      if(display && f.z<displayZ){display();display=undefined;}
      ctx.beginPath();ctx.moveTo(f.a.x,f.a.y);ctx.lineTo(f.b.x,f.b.y);ctx.lineTo(f.c.x,f.c.y);ctx.closePath();
      ctx.fillStyle=ctx.strokeStyle=f.color;ctx.fill();ctx.stroke();
    }
    display?.();
  }
  return {domElement,render,setSize(w:number,h:number){domElement.width=Math.max(1,w);domElement.height=Math.max(1,h);}};
}
