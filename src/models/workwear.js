// Hand-cut silhouettes for Saltwhistle. All pieces are baked into the existing
// animated parts. Dimensions below are in metres in that joint's local frame.
import { townClothes } from './townClothes.js';
import { shade } from '../util.js';

const brass = 0xffc55a, ink = 0x242336, linen = 0xffe9bf, red = 0xc84432;

export function workwear(o, angular) {
  const { trade, coat, skin, hatCol, boots } = o;
  const skipper = trade === 'skipper', nell = trade === 'nell', meg = trade === 'meg', otis = trade === 'otis';
  const local = !skipper && !nell && !meg && !otis;
  const wardrobe = local ? townClothes(o, cut) : null;
  const hair = wardrobe?.hair ?? o.hair ?? o.beard ?? 0x583126;
  const trim = wardrobe?.trim ?? (skipper ? 0x244461 : nell ? 0x144365 : meg ? 0x453745 : 0x6f412b);
  const sleeve = nell ? linen : coat;
  const corners = angular ? 0.92 : 0.52;

  // Stacked octagonal sections. A little more material at the hem, cheek and toe.
  function cut(b, x, y, z, w, h, d, color, top = 1, bottom = 1) {
    const ring = (height, f) => [[-corners, 1], [corners, 1], [1, corners], [1, -corners],
      [corners, -1], [-corners, -1], [-1, -corners], [-1, corners]]
      .map(([u, v]) => [x + u * w * f / 2, y + height, z + v * d * f / 2]);
    const low = ring(0, bottom), high = ring(h, top);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      b.quad(low[i], low[j], high[j], high[i], color);
    }
    b.poly(high, color);
    b.poly(low.reverse(), color);
  }

  function body(b) {
    const width = wardrobe?.width ?? (otis ? 0.57 : nell ? 0.5 : 0.48);
    cut(b, 0, -0.06, 0, width, 0.38, 0.35, coat, 0.9, 1.13);
    cut(b, 0, 0.315, 0, width, 0.24, 0.35, coat, 1.09, 0.9);
    cut(b, 0, 0.55, 0, width, 0.095, 0.35, coat, 0.74, 1.09);
    cut(b, 0, -0.075, 0, width * 1.14, 0.05, 0.406, shade(coat, 0.77));
    if (wardrobe) return wardrobe.jacket(b);
    if (nell || meg) {
      // A long sailcloth apron and a shorter shipwright's leather bib.
      const start = nell ? -0.1 : 0.16;
      b.quad([-0.224,start,0.207],[0.224,start,0.207],[0.146,0.49,0.19],[-0.146,0.49,0.19], trim);
      for (const s of [-1, 1]) {
        b.beam([s*0.12,0.47,0.18],[s*0.16,0.626,0.105],0.033,trim,5);
        b.sphere(s*0.113,0.458,0.198,0.019,brass,5);
      }
      b.box(0, start + 0.09, 0.21, 0.26, 0.115, 0.022, shade(trim,1.35));
      b.box(0, start + 0.19, 0.224, 0.26, 0.017, 0.014, nell ? linen : 0xb6793a);
      if (nell) {
        b.sphere(0.028,0.335,0.206,0.069,linen,6,0.039,0.014);
        b.tri([-0.09,0.29,0.213],[-0.015,0.335,0.213],[-0.09,0.38,0.213],linen);
      } else {
        cut(b,0,0.112,0,0.525,0.085,0.4,0x723d27);
        b.box(0,0.117,0.2,0.106,0.075,0.023,brass);
        b.beam([0.195,0.164,0.135],[0.24,0.35,0.154],0.021,brass,4);
        b.beam([0.24,0.35,0.154],[0.246,0.378,0.157],0.021,linen,4,0.004);
        b.box(0.219,0.012,0.13,0.129,0.177,0.115,0x945533);
      }
    } else {
      cut(b, 0, 0.175, 0, width, 0.099, 0.35, shade(coat,0.85),0.95);
      for (const side of [-1,1]) {
        b.box(side * 0.127,0.045,0.17,0.136,0.092,0.037,shade(coat,0.86));
        b.box(side * 0.127,0.122,0.186,0.149,0.038,0.031,shade(coat,1.08));
        for (let i = 0; i < 3; i++) b.sphere(side*0.084,0.235+i*0.098,0.179,0.018,otis ? brass : trim,5);
      }
      if (otis) {
        for (const s of [-1,1]) {
          b.box(s*0.149,0.324,0.161,0.152,0.135,0.052,trim);
          b.box(s*0.149,0.43,0.181,0.163,0.047,0.04,0xb5874b);
        }
      }
    }
    // Storm cape and knitted scarf.
    if (skipper) {
      cut(b,0,0.435,-0.026,0.62,0.171,0.425,0xe99819,0.76);
      cut(b,0,0.454,-0.025,0.636,0.16,0.44,hatCol,0.72);
      // The reflective stripe runs across the back of the storm flap.
      b.box(0,0.477,-0.232,0.35,0.03,0.015,linen);
    }
    const scarf = nell ? 0xe15338 : meg ? linen : skipper ? trim : 0xda9233;
    cut(b,0,0.553,0,0.477,0.131,0.407,scarf,0.89);
    b.beam([-0.02,0.612,0.188],[0.065,0.493,0.223],0.057,scarf,5,0.063);
    b.beam([0.022,0.609,0.205],[-0.095,0.517,0.22],0.053,shade(scarf,0.86),5);
  }

  function head(b) {
    const w = wardrobe?.headWidth ?? (otis ? 0.457 : 0.428);
    cut(b,0,-0.012,0.018,w,0.133,0.39,skin,1,angular ? 0.94 : 0.73);
    cut(b,0,0.12,0.018,w,0.23,0.39,skin,0.95);
    cut(b,0,0.34,0.01,w,0.069,0.39,skin,0.64,0.95);
    for (const s of [-1,1]) {
      b.sphere(s*0.207,0.142,0,0.044,skin,6,0.062,0.045);
      cut(b,s*0.083,0.137,0.215,0.044,0.067,0.022,ink);
      b.box(s*0.083-0.007,0.18,0.227,0.014,0.014,0.005,linen);
      b.beam([s*0.051,0.232,0.215],[s*0.119,0.238,0.211],0.013,nell ? 0x8e644d : hair,5);
      b.sphere(s*0.124,0.112,0.197,0.046,shade(skin,0.86),5,0.022,0.013);
    }
    cut(b,0,0.103,0.223,0.067,0.057,0.06,shade(skin,0.95),0.65);
    for (const s of [-1,1]) b.beam([0,0.061,0.201],[s*0.049,0.074,0.207],0.009,0x8f4536,4);
    const covered = wardrobe && o.hat !== 'none' && trade !== 'kenji';
    cut(b,0,0.09,-0.113,w+0.025,covered ? 0.211 : 0.273,0.235,hair,1,0.78);
    if (!covered) cut(b,0,0.278,0.008,w+0.027,0.161,0.427,hair,0.78);
    for (const s of [-1,1]) {
      cut(b,s*0.188,0.165,0.082,0.074,covered ? 0.132 : 0.176,0.157,hair,1.13,0.67);
      if (nell || meg) b.sphere(s*0.222,0.103,0.032,0.022,brass,6,0.038);
    }
    if (wardrobe) return wardrobe.hat(b);
    if (skipper) {
      // Deep rear flap, sloping brim, navy band, brass badge.
      cut(b,0,0.163,-0.192,0.493,0.17,0.147,0xe99819,0.83);
      cut(b,0,0.274,-0.026,0.661,0.057,0.677,0xb97914,0.89);
      cut(b,0,0.289,-0.026,0.668,0.081,0.683,hatCol,0.69);
      cut(b,0,0.351,-0.012,0.469,0.145,0.448,hatCol,0.83);
      cut(b,0,0.36,-0.012,0.477,0.045,0.463,trim,0.96);
      cut(b,0,0.495,-0.012,0.39,0.04,0.373,hatCol,0.76);
      b.sphere(0,0.39,0.219,0.042,brass,6,0.04,0.012);
    } else if (nell) {
      b.sphere(0,0.378,-0.165,0.233,hair,8,0.15,0.134);
      b.sphere(0.025,0.487,-0.177,0.157,shade(hair,1.12),7,0.152,0.164);
      cut(b,0,0.337,0,0.492,0.061,0.466,0x1a8090,0.86);
      for (const s of [-1,1]) b.sphere(s*0.105,0.31+s*0.022,0.155,0.125,hair,7,0.068,0.079);
    } else if (meg) {
      cut(b,0,0.28,0,0.477,0.194,0.461,hatCol,0.82);
      cut(b,0,0.269,0,0.491,0.072,0.477,shade(hatCol,1.18));
      for (const x of [-0.095,0.005,0.105]) b.sphere(x,0.305,0.239,0.017,linen,5);
      b.sphere(0.133,0.235,-0.229,0.084,hatCol,6);
      b.beam([0.14,0.21,-0.236],[0.23,0.107,-0.335],0.044,hatCol,5,0.081);
      b.sphere(-0.04,0.065,-0.225,0.138,hair,6,0.217,0.109);
    } else {
      cut(b,0,-0.053,0.079,0.469,0.172,0.332,hair,1,0.69);
      for (const s of [-1,1]) b.sphere(s*0.064,0.086,0.24,0.074,shade(hair,1.24),6,0.037,0.03);
      cut(b,0,0.291,0,0.506,0.171,0.494,hatCol,0.8);
      cut(b,0,0.285,0.21,0.435,0.045,0.255,shade(hatCol,0.78));
      b.box(0,0.34,0.241,0.118,0.069,0.023,brass);
    }
  }

  function upper(b, arm, len) {
    cut(b,0,-len,0,arm ? 0.177 : 0.198,len,0.193,arm ? sleeve : o.pants,1.06,0.91);
    if (arm) cut(b,0,0,0,0.189,0.047,0.205,sleeve,0.51);
  }
  function lower(b, arm, len) {
    cut(b,0,-len,0,0.166,len+0.049,0.173,arm ? sleeve : o.pants,1,0.89);
    if (arm) {
      cut(b,0,-len-0.03,0.016,0.148,0.147,0.162,skin,1,0.75);
      cut(b,0,-len+0.099,0,0.177,0.064,0.192,trim);
      b.sphere(0,-len+0.049,0.084,0.041,skin,5,0.046,0.04);
    } else {
      cut(b,0,-len+0.044,0,0.196,0.19,0.199,boots,1.06,0.92);
      cut(b,0,-len+0.19,0,0.213,0.056,0.22,skipper ? 0xbb801b : shade(boots,1.7));
      cut(b,0,-len-0.01,0.051,0.211,0.048,0.316,0x191f2c);
      cut(b,0,-len+0.037,0.046,0.209,0.092,0.301,boots,0.83);
    }
  }
  // The book and float follow the same forearm as the hand. Local -Y is forward
  // with a bent elbow and local +Z faces up towards the reader.
  function prop(b) {
    if (nell) {
      b.box(-0.106,-0.347,0.095,0.33,0.29,0.033,0x87452c);
      b.box(-0.106,-0.333,0.121,0.302,0.26,0.02,linen);
      b.box(-0.106,-0.332,0.132,0.009,0.252,0.006,0xb39666);
      for (let i = 0; i < 4; i++) b.box(-0.181,-0.135 - i*0.05,0.133,0.102,0.01,0.005,0x5b5551);
    } else if (otis) {
      b.beam([0,-0.25,0.065],[0,-0.356,0.295],0.012,brass,5);
      b.sphere(0,-0.305,0.177,0.068,linen,7,0.062,0.092);
      b.sphere(0,-0.331,0.228,0.062,red,7,0.056,0.068);
    }
  }
  return { body, head, upper, lower, prop: nell || otis ? prop : wardrobe?.prop };
}
