import { resolveThumbUri, storedThumbPath } from '../thumbPaths';

const DOC = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';

describe('thumbPaths', () => {
  it('stores a relative path', () => {
    expect(storedThumbPath('abc.jpg')).toBe('thumbs/abc.jpg');
  });

  it('resolves a relative path against the current document directory', () => {
    expect(resolveThumbUri('thumbs/abc.jpg', DOC)).toBe(`${DOC}thumbs/abc.jpg`);
    expect(resolveThumbUri('thumbs/abc.jpg', DOC.slice(0, -1))).toBe(`${DOC}thumbs/abc.jpg`);
  });

  it('re-bases a stale absolute path from an older build', () => {
    const old = 'file:///var/mobile/Containers/Data/Application/OLD/Documents/thumbs/abc.jpg';
    expect(resolveThumbUri(old, DOC)).toBe(`${DOC}thumbs/abc.jpg`);
  });

  it('leaves remote/demo URLs alone', () => {
    expect(resolveThumbUri('https://picsum.photos/300/300?random=1', DOC)).toBe(
      'https://picsum.photos/300/300?random=1'
    );
    expect(resolveThumbUri('', DOC)).toBe('');
  });
});
