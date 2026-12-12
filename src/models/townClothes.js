// Clothes for the town rig. Details stay attached to a single joint, so a
// whole crowd can wear them without adding separate meshes for every button.
import { shade } from '../util.js';

const navy = 0x20384e, brass = 0xf3b749, cream = 0xffedcb, leather = 0x784127;
const teal = 0x127874, red = 0xc63e33;
const sides = [-1, 1];

export function townClothes(o, cut) {
  const { trade, coat, hatCol: cap, beard } = o;
  const child = trade === 'child' || trade === 'pip';
  const mayor = trade === 'brine', angler = trade === 'tobias', keeper = trade === 'amos';
  const host = trade === 'molly', doctor = trade === 'wren', chef = trade === 'kenji';
  const hair = o.hair || beard || (child ? 0x753c24 : 0x4a3024);
  const width = child ? 0.456 : angler || keeper ? 0.565 : host ? 0.488 : 0.52;
  const headWidth = child ? 0.478 : beard ? 0.456 : 0.428;
  const trim = host ? 0x90323d : mayor || keeper ? brass : angler || doctor ? leather : navy;

  function jacket(b) {
    if (mayor) {
      // Navy lapels and the brass chain of office over a claret reefer coat.
      for (const s of sides) {
        b.tri([s * 0.22, 0.57, 0.15], [0, 0.29, 0.188], [s * 0.065, 0.64, 0.158], navy);
        b.beam([s * 0.176, 0.61, 0.15], [s * 0.117, 0.44, 0.204], 0.017, brass, 5);
        b.beam([s * 0.117, 0.44, 0.204], [0, 0.38, 0.212], 0.016, brass, 5);
        for (let i = 0; i < 3; i++) b.box(s * 0.092, 0.035 + i * 0.095, 0.193 - i * 0.01, 0.038, 0.036, 0.019, brass);
      }
      b.sphere(0, 0.355, 0.219, 0.077, brass, 8, 0.078, 0.022);
      b.sphere(0, 0.355, 0.24, 0.042, teal, 6, 0.043, 0.012);
    } else if (host || o.hat === 'chef') {
      const apron = host ? trim : 0x18605e;
      cut(b, 0, -0.108, 0, width * 1.2, 0.37, 0.44, apron, 0.81);
      b.quad([-0.182, 0.24, 0.19], [0.182, 0.24, 0.19], [0.125, 0.51, 0.197], [-0.125, 0.51, 0.197], apron);
      for (const s of sides) b.beam([s * 0.12, 0.47, 0.193], [s * 0.165, 0.63, 0.094], 0.028, apron, 4);
      cut(b, 0, 0.183, 0, width * 1.05, 0.059, 0.41, cream);
      b.box(0, -0.041, 0.214, 0.29, 0.142, 0.021, shade(apron, 1.24));
      b.box(0, 0.09, 0.228, 0.3, 0.019, 0.016, cream);
    } else if (chef) {
      // Overlapping lapels, indigo waist tie and a rolled side towel.
      b.quad([-0.19, 0.58, 0.173], [-0.122, 0.58, 0.173], [0.033, 0.404, 0.192], [-0.019, 0.375, 0.192], navy);
      b.quad([0.126, 0.58, 0.182], [0.194, 0.58, 0.182], [-0.099, 0.21, 0.198], [-0.164, 0.21, 0.198], navy);
      cut(b, 0, 0.08, 0, 0.57, 0.132, 0.402, navy, 0.94);
      cut(b, 0, 0.123, 0, 0.576, 0.027, 0.407, cap);
      b.box(0.201, -0.112, 0.145, 0.119, 0.276, 0.085, cream);
      b.box(0.201, -0.071, 0.19, 0.118, 0.02, 0.012, cap);
    } else if (doctor || angler || o.hat === 'bucket') {
      for (const s of sides) {
        cut(b, s * 0.151, 0.085, 0.152, 0.199, 0.205, 0.106, shade(coat, 0.78));
        b.box(s * 0.151, 0.227, 0.201, 0.191, 0.063, 0.038, trim);
        b.box(s * 0.151, 0.224, 0.22, 0.03, 0.035, 0.014, brass);
      }
      if (doctor) {
        b.beam([-0.184, 0.627, 0.12], [0.206, 0.14, 0.24], 0.034, leather, 4);
        cut(b, 0.24, 0.035, 0.194, 0.233, 0.177, 0.149, leather);
        b.box(0.24, 0.131, 0.266, 0.19, 0.08, 0.018, 0xc3894a);
      }
    } else if (child) {
      // Pack visible from behind, sewn diamond on the chest.
      cut(b, 0, 0.04, -0.229, 0.411, 0.435, 0.247, teal, 0.85);
      cut(b, 0, 0.329, -0.232, 0.416, 0.129, 0.263, brass, 0.92);
      for (const s of sides) b.beam([s * 0.162, 0.606, 0.123], [s * 0.174, 0.168, 0.16], 0.028, teal, 4);
      b.quad([0, 0.14, 0.198], [0.1, 0.264, 0.197], [0, 0.367, 0.196], [-0.1, 0.264, 0.197], cream);
    } else if (keeper || o.hat === 'beanie' || o.hat === 'bandana') {
      for (const y of [0.081, 0.177, 0.273]) cut(b, 0, y, 0, width * 1.08, 0.043, 0.382, keeper ? 0x679aa0 : cream, 0.98);
    } else {
      for (const s of sides) {
        b.box(s * 0.144, 0.106, 0.153, 0.159, 0.104, 0.044, shade(coat, 0.77));
        for (let i = 0; i < 3; i++) b.box(s * 0.077, 0.244 + i * 0.095, 0.177, 0.035, 0.035, 0.022, brass);
      }
    }
    let scarf = red;
    if (mayor || chef || o.hat === 'cap') scarf = cream;
    else if (keeper || angler || host || o.hat === 'bandana') scarf = brass;
    else if (child || doctor) scarf = teal;
    else if (o.hat === 'none' || o.hat === 'beanie') scarf = navy;
    cut(b, 0, 0.542, 0, 0.494, 0.139, 0.42, scarf, 0.88);
    if (!chef && !mayor) b.beam([0.064, 0.595, 0.193], [0.166, 0.367, 0.21], 0.069, scarf, 5, 0.058);
  }

  function hat(b) {
    if (beard) {
      cut(b, 0, -0.065, 0.073, 0.468, 0.184, 0.36, beard, 1, 0.66);
      if (angler) {
        cut(b, 0, -0.168, 0.207, 0.308, 0.19, 0.142, beard, 1.26, 0.35);
        for (const s of sides) b.sphere(s * 0.095, -0.055, 0.22, 0.079, beard, 5, 0.1, 0.063);
      }
      for (const s of sides) {
        b.sphere(s * 0.072, 0.086, 0.25, 0.087, shade(beard, 1.14), 6, 0.039, 0.042);
        cut(b, s * 0.178, 0.05, 0.1, 0.07, 0.129, 0.161, beard);
      }
    }
    if (o.hat === 'captain') {
      cut(b, 0, 0.289, 0.191, 0.464, 0.046, 0.291, navy);
      cut(b, 0, 0.296, 0, 0.514, 0.116, 0.491, navy);
      cut(b, 0, 0.345, 0, 0.526, 0.031, 0.498, brass);
      cut(b, 0, 0.389, 0, 0.524, 0.124, 0.495, cap, 1.15);
      cut(b, 0, 0.51, 0, 0.6, 0.045, 0.566, shade(cap, 1.16), 0.76);
      b.sphere(0, 0.402, 0.263, 0.064, brass, 7, 0.076, 0.015);
      if (mayor) b.sphere(0, 0.18, -0.199, 0.176, hair, 7, 0.153, 0.144);
    } else if (o.hat === 'bucket' || o.hat === 'souwester') {
      cut(b, 0, 0.264, 0, 0.67, 0.083, 0.619, cap, 0.74);
      cut(b, 0, 0.34, 0, 0.504, 0.17, 0.486, cap, 0.85);
      cut(b, 0, 0.349, 0, 0.514, 0.064, 0.495, doctor ? teal : leather, 0.94);
      if (angler) {
        b.beam([0.216, 0.364, 0.122], [0.322, 0.58, 0.097], 0.019, red, 5, 0.052);
        b.sphere(0.304, 0.563, 0.103, 0.053, cream, 6, 0.073, 0.045);
      }
    } else if (o.hat === 'beanie') {
      cut(b, 0, 0.287, 0, 0.529, 0.18, 0.509, cap, 0.91);
      cut(b, 0, 0.462, 0, 0.484, 0.091, 0.47, cap, 0.41);
      cut(b, 0, 0.274, 0, 0.558, 0.094, 0.532, shade(cap, 1.23), 0.99);
      b.box(-0.076, 0.286, 0.269, 0.093, 0.061, 0.012, keeper ? brass : cream);
      if (!keeper) b.sphere(0, 0.563, 0, child ? 0.114 : 0.079, cream, 6);
    } else if (o.hat === 'chef') {
      cut(b, 0, 0.285, 0, 0.503, 0.201, 0.48, cap);
      for (let i = -1; i <= 1; i++) b.sphere(i * 0.147, 0.49, 0, 0.163, cap, 6, i ? 0.136 : 0.19, 0.254);
    } else if (o.hat === 'bandana') {
      cut(b, 0, 0.269, 0, 0.516, 0.122, 0.475, cap);
      b.sphere(-0.112, 0.291, -0.232, 0.089, cap, 6);
      b.beam([-0.11, 0.292, -0.231], [-0.222, 0.107, -0.294], 0.034, cap, 4, 0.07);
      if (chef) {
        b.sphere(0, 0.33, 0.241, 0.048, cream, 7, 0.049, 0.01);
        b.sphere(0.043, 0.438, 0, 0.184, hair, 6, 0.103, 0.19);
      } else cut(b, 0, 0.375, 0, 0.498, 0.112, 0.465, cap, 0.69);
    } else if (o.hat === 'cap') {
      cut(b, 0, 0.287, 0, 0.527, 0.196, 0.515, cap, 0.81);
      cut(b, 0, 0.281, 0.191, 0.442, 0.047, 0.28, shade(cap, 0.84));
      b.sphere(0, 0.484, 0, 0.042, trim, 5);
    } else {
      for (const s of sides) {
        b.sphere(s * 0.181, 0.228, -0.041, 0.115, hair, 6, 0.216, 0.18);
        b.sphere(s * 0.092, 0.35, 0.147, 0.148, hair, 6, 0.076 + s * 0.022, 0.105);
      }
      if (host) {
        b.sphere(0, 0.33, -0.195, 0.222, hair, 8, 0.223, 0.153);
        cut(b, 0, 0.362, 0, 0.524, 0.074, 0.496, trim, 0.86);
        for (const s of sides) b.sphere(0.16 + s * 0.06, 0.421 + s * 0.035, 0.108, 0.082, red, 6, 0.064, 0.075);
      }
    }
    if (host || doctor) for (const side of sides) b.sphere(side * 0.224, 0.094, 0.049, 0.026, brass, 6, 0.046);
    if (doctor || mayor) {
      for (const s of sides) for (let k = 0; k < 8; k++) {
        const point = i => [s * 0.09 + 0.073 * Math.cos(i * Math.PI / 4), 0.166 + 0.069 * Math.sin(i * Math.PI / 4), 0.242];
        b.beam(point(k), point(k + 1), 0.009, doctor ? navy : leather, 4);
      }
      b.box(0, 0.163, 0.242, 0.044, 0.016, 0.014, brass);
    }
  }

  // The innkeeper balances a stoneware mug on her left palm.
  function mug(b) {
    b.push().move(0, -0.267, 0.104).rotX(Math.PI / 2);
    cut(b, 0, 0, 0, 0.184, 0.183, 0.184, teal, 1.06);
    cut(b, 0, 0.179, 0, 0.205, 0.021, 0.205, cream);
    cut(b, 0, 0.2, 0, 0.166, 0.006, 0.166, 0x704027);
    b.pop();
    b.beam([0.075, -0.267, 0.246], [0.15, -0.267, 0.225], 0.019, teal, 5);
    b.beam([0.15, -0.267, 0.225], [0.15, -0.267, 0.153], 0.02, teal, 5);
    b.beam([0.15, -0.267, 0.153], [0.074, -0.267, 0.148], 0.019, teal, 5);
  }
  return { width, headWidth, trim, hair, jacket, hat, prop: host ? mug : null };
}
