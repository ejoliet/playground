const first = 9007199254741000n;
export const id = number => (first + BigInt(number)).toString();
const row = (number, ra = 0, extra = {}) => ({
  id: id(number), ra, dec: 0, parallax: 2, parallax_error: 3, pmra: -4,
  pmra_error: 1, pmdec: 0, pmdec_error: 1, g: 12, color: 1, ...extra,
});
const edge = (a, b, extra = {}) => ({
  a_id: id(a), b_id: id(b), angular_distance: 1, probable: true, propagated: true, ...extra,
});

export const fixture = {
  a: [row(1), row(2, 0, { model: 'single' }), row(3), row(4), row(5), row(6), row(7), row(8),
    row(9, 359.90), row(10, .23)],
  b: [row(1), row(2), row(13), row(14), row(15), row(16), row(17), row(18), row(19, .12), row(20, .20)],
  bAll: [row(12, 0, { model: 'binary', demoted: true, parallax: 12, parallax_error: 4 })],
  links: [edge(1, 1), edge(2, 12, { propagated: false }), edge(3, 13), edge(3, 14),
    edge(4, 15), edge(5, 15), edge(6, 16), edge(6, 17), edge(7, 17), edge(9, 19), edge(10, 20)],
};
export const cone = { ra: 0, dec: 0, radius: .11 };
