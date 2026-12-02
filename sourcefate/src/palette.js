export const palette = {
  kept: { color: '#b9cbc9', mark: '●', shape: 0 },
  renumbered: { color: '#56b4e9', mark: '■', shape: 1 },
  split: { color: '#e69f00', mark: '◆', shape: 2 },
  merged: { color: '#009e73', mark: '▲', shape: 3 },
  ambiguous: { color: '#cc79a7', mark: '✚', shape: 4 },
  vanished: { color: '#d55e00', mark: '×', shape: 5 },
  appeared: { color: '#f0e442', mark: '○', shape: 6 },
};
export const rgb = color => color.match(/[a-f0-9]{2}/gi).map(byte => parseInt(byte, 16) / 255);
