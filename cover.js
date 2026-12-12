// Draw the title screen on an integer pixel grid so it scales with the sprites.
(() => {
  const ctx = document.getElementById('cover').getContext('2d');
  const ink = '#0a1031';
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function diamond(x, y, radius, left, right = left) {
    for (let dy = -radius / 2; dy < radius / 2; dy++) {
      const extent = radius - Math.abs(2 * dy + 1);
      rect(x - extent, y + dy, extent, 1, left);
      rect(x, y + dy, extent, 1, right);
    }
  }
  function disc(x, y, dark) {
    const layer = (dy, widths, color) => widths.forEach((width, i) =>
      rect(x - width, y + dy + i, width * 2, 1, color));
    layer(-7, [3,5,6,7,8,8,8,8,7,6,4], ink);
    layer(-5, [4,6,7,7,7,6,4,3], dark ? '#50557b' : '#98a9d7');
    layer(-6, [3,5,6,7,7,6,5,3], dark ? '#222648' : '#fffbed');
    layer(-6, [3,5], dark ? '#494e70' : '#fff');
    rect(x - 5, y - 4, 3, 1, dark ? '#9098bf' : '#fff');
    rect(x - 3, y - 5, 3, 1, dark ? '#a6b3df' : '#fff');
  }
  function glint(x, y, radius, color) {
    rect(x, y - radius, 1, radius * 2 + 1, color);
    rect(x - radius, y, radius * 2 + 1, 1, color);
    if (radius > 2) rect(x - 1, y - 1, 3, 3, '#fff9ce');
  }

  // Indigo stepped rim, jade playing surface, then discs from back to front.
  for (let y = 63; y >= 51; y--) diamond(98, y, 92, ink);
  for (let y = 60; y >= 52; y--) diamond(98, y, 88, '#465293', '#293467');
  diamond(98, 52, 88, '#b5c9ff', '#788eda');
  diamond(98, 52, 84, ink);
  diamond(98, 52, 80, '#0c514d');
  const position = [
    '........',
    '...w....',
    '..wbb...',
    '..bwwb..',
    '.wwbb...',
    '...bwb..',
    '....w...',
    '........'
  ];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 98 + (col - row) * 10;
      const y = 17 + (row + col) * 5;
      diamond(x, y, 8, (col + row) % 2 ? '#31b590' : '#239e80');
      if (position[row][col] !== '.') diamond(x, y + 1, 8, '#105056');
    }
  }
  position.forEach((row, r) => Array.from(row).forEach((value, c) => {
    if (value !== '.') disc(98 + (c - r) * 10, 17 + (r + c) * 5, value === 'b');
  }));
  glint(28, 26, 4, '#ffdf6c');
  glint(40, 16, 2, '#ffffed');
  glint(157, 81, 4, '#ffe47a');
  glint(172, 76, 2, '#ffffff');
  glint(152, 21, 3, '#c5fbff');
  glint(51, 87, 2, '#ffffff');
})();
