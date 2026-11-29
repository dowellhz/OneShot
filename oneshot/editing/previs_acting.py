"""Animation features shared by whitebox previews and the server frame renderer."""

from math import cos, hypot, radians, sin

AXES = ("x", "y", "z")
JOINTS = ("leftHand", "rightHand", "leftFoot", "rightFoot")
NEUTRAL = (0, -.4, .37, 0, .4, .37, 0, -.17, 0, 0, .17, 0, 0)


def timed(entries, end, normalize):
    if not isinstance(entries, list) or len(entries) > 32:
        raise ValueError("白模动作轨道最多支持 32 个关键帧")
    previous, result = -1, []
    for entry in entries:
        if not isinstance(entry, dict) or type(entry.get("t")) is not int or not previous < entry["t"] <= end:
            raise ValueError("白模动作关键帧必须按时间排列")
        previous = entry["t"]
        result.append({"t": previous, **normalize(entry)})
    return result


def validate(scene, source, end, bounded):
    def shift(entry):
        return {axis: bounded(entry.get(axis), -100, 100) for axis in AXES}

    def vector(values, size, low, high):
        if not isinstance(values, list) or len(values) != size:
            raise ValueError("白模动作坐标无效")
        return [bounded(v, low, high) for v in values]

    def stance(entry):
        pose = vector(entry.get("pose"), 13, -2, 2)
        bounded(pose[0], 0, .35)
        return {"pose": pose}

    actor_ids = {o["id"] for o in scene["objects"] if o["shape"] == "figure"}

    def attachment(entry):
        actor, joint = entry.get("actor"), entry.get("joint")
        yaw = bounded(entry.get("yaw"), -1440, 1440)
        if actor is None:
            return {"actor": None, "yaw": yaw, "offset": vector(entry.get("offset"), 3, -200, 200)}
        if not isinstance(actor, str) or actor not in actor_ids or joint not in JOINTS[:2]:
            raise ValueError("白模道具绑定必须指向场景人物的手")
        return {"actor": actor, "joint": joint, "yaw": yaw}

    if "cameraShifts" in source:
        scene["cameraShifts"] = timed(source["cameraShifts"], end, shift)
    for item, raw in zip(scene["objects"], source["objects"]):
        if "shifts" in raw:
            item["shifts"] = timed(raw["shifts"], end, shift)
        if "stances" in raw:
            if item["shape"] != "figure":
                raise ValueError("只有白模人物支持姿势关键帧")
            item["stances"] = timed(raw["stances"], end, stance)
        if "attachments" in raw:
            if item["shape"] == "figure":
                raise ValueError("白模人物不能绑定为道具")
            item["attachments"] = timed(raw["attachments"], end, attachment)


def translated(sample, track, fields, tick, shifts):
    pose = dict(sample(track, tick, fields))
    for shift in shifts:
        if shift["t"] > tick:
            break
        for axis in AXES:
            pose[axis] += shift[axis]
    return pose


def stance_at(item, tick):
    keys = item.get("stances")
    if not keys:
        return NEUTRAL
    for index, b in enumerate(keys):
        if b["t"] >= tick:
            if not index:
                return b["pose"]
            a = keys[index-1]
            f = (tick-a["t"])/(b["t"]-a["t"])
            return [x+(y-x)*f for x,y in zip(a["pose"], b["pose"])]
    return keys[-1]["pose"]


def object_at(scene, item, tick, sample, fields):
    def raw(obj):
        return translated(sample, obj["keys"], fields, tick, obj.get("shifts", ()))

    pose = raw(item)
    event = next((entry for entry in reversed(item.get("attachments", ())) if entry["t"] <= tick), None)
    if not event:
        return pose
    if event["actor"] is None:
        for axis, offset in zip(AXES, event["offset"]):
            pose[axis] += offset
        pose["yaw"] += event["yaw"]
        return pose
    actor = next((obj for obj in scene["objects"] if obj["id"] == event["actor"]), None)
    if actor:
        body = raw(actor)
        start = 1+3*JOINTS.index(event["joint"])
        x,y,z = stance_at(actor, tick)[start:start+3]
        x,z = x*actor["width"],z*actor["depth"]
        a = radians(body["yaw"])
        pose.update(x=body["x"]+x*cos(a)-z*sin(a), y=body["y"]+y*actor["height"]-item["height"]/2,
                    z=body["z"]+x*sin(a)+z*cos(a), yaw=body["yaw"]+event["yaw"])
    return pose


def figure_faces(item, tick, box, unit, cross):
    pose = stance_at(item, tick)
    lower, lean = pose[0], pose[0]*.55
    parts = [((0,.82-lower,lean),(0,1-lower,lean),.43,.70,1),
             ((0,.42-lower/2,0),(0,.81-lower,lean),.63,.75,1)]
    for index, side in enumerate((-1,1,-1,1)):
        arm = index < 2
        start = (side*.40,.77-lower,lean) if arm else (side*.17,.43-lower/2,0)
        end = pose[1+index*3:4+index*3]
        middle = [(a+b)/2 for a,b in zip(start,end)]
        middle[2] += -.09 if arm else .10
        spec = (.16,.45,.96) if arm else (.24,.50,.91)
        parts.extend(((start,middle,*spec),(middle,end,*spec)))
    for start, end, width, depth, shade in parts:
        vector = tuple(b-a for a,b in zip(start,end))
        y = unit(vector,(0,1,0))
        reference = (0,0,1) if abs(y[0]) > .95 else (1,0,0)
        dot = sum(a*b for a,b in zip(reference,y))
        x = unit(tuple(a-dot*b for a,b in zip(reference,y)),(1,0,0))
        z = cross(x,y)
        for points, light in box(0,0,0,width,max(.005,hypot(*vector)),depth,shade):
            yield [tuple(v+a*x[i]+b*y[i]+c*z[i] for i,v in enumerate(start)) for a,b,c in points], light
