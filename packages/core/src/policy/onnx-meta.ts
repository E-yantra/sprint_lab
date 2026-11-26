/**
 * The metadata an ONNX export embeds (ModelProto.metadata_props, field 14): key/value text such
 * as joint_names and default_joint_pos. onnxruntime-web does not expose it, so this reads the
 * top level of the protobuf and skips everything else.
 */
export function readOnnxMetadata(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  const text = new TextDecoder();
  let i = 0;
  const bad = (why: string): never => {
    throw new Error(`not an ONNX model (${why})`);
  };
  const varint = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      if (i >= bytes.length || shift > 49) bad('truncated number');
      const b = bytes[i++];
      value += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return value;
    }
  };
  const skip = (wire: number) => {
    if (wire === 0) varint();
    else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else if (wire === 2) {
      const len = varint(); // before i is read: `i += varint()` would add to the old i
      i += len;
    }
    else bad(`wire type ${wire}`);
    if (i > bytes.length) bad('truncated field');
  };
  while (i < bytes.length) {
    const tag = varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field !== 14 || wire !== 2) {
      skip(wire);
      continue;
    }
    const len = varint();
    const end = i + len;
    if (end > bytes.length) bad('truncated metadata');
    let key = '';
    let value = '';
    while (i < end) {
      const t = varint();
      if (t % 8 !== 2) {
        skip(t % 8);
        continue;
      }
      const len = varint();
      const s = text.decode(bytes.subarray(i, i + len));
      i += len;
      if (Math.floor(t / 8) === 1) key = s;
      else if (Math.floor(t / 8) === 2) value = s;
    }
    out[key] = value;
  }
  return out;
}
