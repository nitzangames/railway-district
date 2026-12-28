"""Quick clay pictures of meshes from several sides while modelling: look({'body': (V, F)}, 'shots/clay.png')."""
import math
import os
import numpy as np


def look(parts, path, views=((0, 5), (45, 5), (90, 5), (180, 5)), size=(520, 1000), target=None, height=None, cols=None, samples=10):
    """parts: name -> (points, faces[, colour]). views: (degrees round from the front, degrees up). height: metres the picture shows."""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    from kit.export import cycles
    cycles(samples)
    sc.cycles.use_denoising = True
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.32, .34, .38, 1)
    lo, hi = np.full(3, 9.), np.full(3, -9.)
    for name, p in parts.items():
        V, F = np.asarray(p[0]), np.asarray(p[1])
        lo, hi = np.minimum(lo, V.min(0)), np.maximum(hi, V.max(0))
        me = bpy.data.meshes.new(name)
        me.from_pydata(np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).tolist(), [], F.tolist())
        me.shade_smooth()
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*(p[2] if len(p) > 2 else (.5, .42, .37)), 1)
        b.inputs['Roughness'].default_value = .55
        me.materials.append(m)
        sc.collection.objects.link(bpy.data.objects.new(name, me))
    c = np.asarray(target if target is not None else (lo + hi) / 2, float)
    hgt = height or (hi - lo)[1] * 1.08
    for e, az, el, en in ((7, -40, 40, 3.2), (12, 70, 20, 1.0)):
        L = bpy.data.lights.new('l', 'SUN')
        L.energy, L.angle = en, math.radians(e)
        o = bpy.data.objects.new('l', L)
        o['az'], o['el'] = az, el
        sc.collection.objects.link(o)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle = math.radians(20)
    sc.collection.objects.link(cam)
    sc.camera = cam
    from mathutils import Euler
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.view_settings.view_transform = 'AgX' if 'AgX' in [v.name for v in type(sc.view_settings).bl_rna.properties['view_transform'].enum_items] else 'Standard'
    d = hgt / 2 / math.tan(math.radians(10))
    ims = []
    for i, (az, el) in enumerate(views):
        a, e = math.radians(az), math.radians(el)
        # Front of the figure is -Z in kit space, +Y in Blender's.
        cam.location = (c[0] + d * math.sin(a) * math.cos(e), -c[2] + d * math.cos(a) * math.cos(e), c[1] + d * math.sin(e))
        cam.rotation_euler = Euler((math.pi / 2 - e, 0, math.pi - a))
        for o in sc.objects:
            if o.type == 'LIGHT':
                o.rotation_euler = Euler((math.radians(90 - o['el']), 0, math.pi - a + math.radians(o['az'])))
        sc.render.filepath = bpy.app.tempdir + f'v{i}.png'
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath)
        b = np.empty(size[0] * size[1] * 4, np.float32)
        im.pixels.foreach_get(b)
        ims.append(b.reshape(size[1], size[0], 4))
    cols = cols or len(ims)
    while len(ims) % cols:
        ims.append(np.zeros_like(ims[0]))
    rows = [np.concatenate(ims[i:i + cols], 1) for i in range(0, len(ims), cols)]
    out = np.concatenate(rows[::-1], 0)
    im = bpy.data.images.new('sheet', out.shape[1], out.shape[0])
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw, im.file_format = os.path.abspath(path), 'PNG'
    im.save()
