import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  areNamesSimilar,
  levenshtein,
  normalizeName,
  similarityRatio,
} from '../../src/places/similarity.js';

describe('normalizeName', () => {
  it('removes diacritics, case, punctuation and stop words', () => {
    assert.equal(normalizeName('  Parque da Aclimação!! '), 'parque aclimacao');
    assert.equal(normalizeName('Cachoeira-dos-Ícaros'), 'cachoeira icaros');
  });

  it('keeps stop words when the name has nothing else', () => {
    assert.equal(normalizeName('Do'), 'do');
  });

  it('is deterministic', () => {
    assert.equal(normalizeName('Pico do Jaraguá'), normalizeName('Pico do Jaraguá'));
  });
});

describe('levenshtein / similarityRatio', () => {
  it('computes edit distance', () => {
    assert.equal(levenshtein('kitten', 'sitting'), 3);
    assert.equal(levenshtein('', 'abc'), 3);
    assert.equal(levenshtein('same', 'same'), 0);
  });

  it('returns a ratio between 0 and 1', () => {
    assert.equal(similarityRatio('abc', 'abc'), 1);
    assert.equal(similarityRatio('abc', 'xyz'), 0);
  });
});

describe('areNamesSimilar (RN-03 criterion)', () => {
  const similar: Array<[string, string]> = [
    ['Parque da Aclimação', 'Parque Aclimacao'], // accents + stop words
    ['Parque Ibirapuera', 'Ibirapuera'], // token containment
    ['Parque Ibirapuera', 'Parque Ibirapeura'], // typo
    ['PARQUE VILLA-LOBOS', 'parque villa lobos'], // case + punctuation
  ];
  for (const [a, b] of similar) {
    it(`"${a}" ~ "${b}"`, () => assert.equal(areNamesSimilar(a, b), true));
  }

  const different: Array<[string, string]> = [
    ['Parque Ibirapuera', 'Parque Villa-Lobos'],
    ['Trilha do Pico', 'Cachoeira Grande'],
    ['Lago Azul', 'Lago Verde'],
  ];
  for (const [a, b] of different) {
    it(`"${a}" ≁ "${b}"`, () => assert.equal(areNamesSimilar(a, b), false));
  }
});
