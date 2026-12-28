"""Pack the supplied local Sketchfab archives without extracting archive paths."""
import json,struct,sys,zipfile
from pathlib import Path
root=Path(sys.argv[1])
out=Path('public/models')
out.mkdir(exist_ok=True,parents=True)
def chunk(data,kind):
 return struct.pack('<I4s',len(data),kind)+data
for name,file in [('thanos','thanos'),('rocket','model-originals/rocket_racoontexturedrigged'),('matina','model-originals/matina'),('frog','model-originals/7e4cabca55cf4a1cacb0aa9754c5811e')]:
 with zipfile.ZipFile(root/(file+'.zip')) as z:
  assert sum(x.file_size for x in z.infolist())<300_000_000
  g=json.loads(z.read('scene.gltf'))
  buf=bytearray(z.read('scene.bin'))
  assert len(g['buffers'])==1 and g['buffers'][0]['uri']=='scene.bin'
  for image in g['images']:
   path=image.pop('uri')
   assert path.startswith('textures/') and '..' not in path
   data=z.read(path)
   assert data.startswith((b'\x89PNG',b'\xff\xd8'))
   buf.extend(bytes(-len(buf)%4))
   image.update(mimeType='image/png' if data[0]==137 else 'image/jpeg',bufferView=len(g['bufferViews']))
   g['bufferViews'].append(dict(buffer=0,byteOffset=len(buf),byteLength=len(data)))
   buf.extend(data)
  g['buffers']=[dict(byteLength=len(buf))]
  j=json.dumps(g,separators=(',',':')).encode()
  body=chunk(j+b' '*(-len(j)%4),b'JSON')+chunk(buf+bytes(-len(buf)%4),b'BIN\0')
  (out/(name+'.glb')).write_bytes(struct.pack('<4sII',b'glTF',2,len(body)+12)+body)
  (out/(name+'.txt')).write_bytes(z.read('license.txt'))
  print(name,len(body),[c.get('name') for c in g.get('animations',[])])
