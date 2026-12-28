"""Draping: Blender's cloth solver, run at tool time on a garment over a moving body."""
import numpy as np


def _mesh(name, V, F):
    import bpy
    me = bpy.data.meshes.new(name)
    V = np.asarray(V, np.float32)
    F = np.asarray(F, np.int32)
    me.vertices.add(len(V))
    me.vertices.foreach_set('co', to_b(V).ravel())
    use = np.ones(F.shape, bool)
    if F.shape[1] == 4:
        use[:, 3] = F[:, 3] != F[:, 2]
    me.loops.add(int(use.sum()))
    me.loops.foreach_set('vertex_index', F[use])
    me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.r_[0, np.cumsum(use.sum(1))[:-1]].astype(np.int32))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _keys(ob, shapes, frames):
    """Move an object's points through the given shapes, evenly over the frames."""
    ob.shape_key_add(name='b')
    n = len(shapes) - 1
    for i, B in enumerate(shapes[1:], 1):
        sk = ob.shape_key_add(name=f'k{i}', from_mix=False)
        sk.data.foreach_set('co', to_b(B).ravel())
        f = 2 + frames * i / n
        for t, v in ((f - frames / n, 0), (f, 1), (f + frames / n, 0)):
            if i == n and t > f:
                continue
            sk.value = v
            sk.keyframe_insert('value', frame=t)
    for layer in ob.data.shape_keys.animation_data.action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for fc in bag.fcurves:
                    for kp in fc.keyframe_points:
                        kp.interpolation = 'LINEAR'


def to_b(V):
    return np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).astype(np.float32)


def from_b(V):
    return np.stack([V[:, 0], V[:, 2], -V[:, 1]], 1).astype(float)


def drape(V, F, body, body_faces, frames=40, settle=20, pin=None, shrink=None, slack=.06, tight=.10, stiff=15., bend=.6, mass=.35, gap=.004, friction=12., selfc=True, gravity=1.0, wind=None,
          quality=6, damp=2.0, keep=(), pressure=0.0, follow=None):
    """V, F: garment as sewn. body: list of body positions, evenly spread over `frames`, or one array for a still body.

    slack: how much longer than measured the cloth is cut, tight: how much shorter where shrink (0..1 per point) says so. pin: 0..1 per point,
    how firmly it keeps to its place, or to `follow`: where the garment would be if it moved with the body, one array per body position.
    Returns the garment after the body stopped and `settle` more frames; with keep, also at those frames.
    """
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    body = body if isinstance(body, list) else [body]
    col = _mesh('body', body[0], body_faces)
    if len(body) > 1:
        _keys(col, body, frames)
    col.modifiers.new('c', 'COLLISION')
    col.collision.thickness_outer = gap
    col.collision.thickness_inner = .02
    col.collision.cloth_friction = friction
    col.collision.damping = .6
    ob = _mesh('cloth', V, F)
    if follow is not None and len(follow) > 1:
        _keys(ob, follow, frames)
    mod = ob.modifiers.new('cloth', 'CLOTH')
    s, c = mod.settings, mod.collision_settings
    s.quality, s.mass, s.air_damping = quality, mass, damp
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness = stiff * .35
    s.bending_stiffness = bend
    s.tension_damping = s.compression_damping = s.shear_damping = 8
    s.bending_damping = .8
    s.shrink_min = -slack
    if shrink is not None:
        g = ob.vertex_groups.new(name='shrink')
        for i in np.nonzero(shrink > .003)[0]:
            g.add([int(i)], float(shrink[i]), 'REPLACE')
        s.vertex_group_shrink = 'shrink'
        s.shrink_max = tight
    if pin is not None:
        g = ob.vertex_groups.new(name='pin')
        for i in np.nonzero(pin > .003)[0]:
            g.add([int(i)], float(pin[i]), 'REPLACE')
        s.vertex_group_mass = 'pin'
        s.pin_stiffness = 1
    if pressure:
        s.use_pressure, s.uniform_pressure_force = True, pressure
    s.effector_weights.gravity = gravity
    c.collision_quality = 3
    c.distance_min = gap
    c.use_self_collision = selfc
    c.self_distance_min = min(gap, .003)
    if wind is not None:
        bpy.ops.object.effector_add(type='WIND')
        w = bpy.context.object
        w.field.strength = wind[1]
        from mathutils import Vector
        w.rotation_euler = Vector(to_b(np.array([wind[0]], float))[0]).to_track_quat('Z', 'Y').to_euler()
        for f, v in ((1, wind[1]), (wind[2], wind[1]), (wind[2] + 1, 0)):
            w.field.strength = v
            w.field.keyframe_insert('strength', frame=f)
    end = 2 + (frames if len(body) > 1 else 0) + settle
    sc.frame_start, sc.frame_end = 1, end
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, end
    got = {}

    def read():
        me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        b = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', b)
        return from_b(b.reshape(-1, 3))
    for f in range(1, end + 1):
        sc.frame_set(f)
        if f in keep:
            got[f] = read()
    out = read()
    return (out, got) if keep else out
