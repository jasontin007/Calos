import { describe, expect, it } from 'vitest';
import { FoodAnalysisResponseSchema } from '@calos/shared';
import { mockAnalyzePhoto, mockAnalyzeText } from '../services/mock-analyzer.js';
import {
  getPhotoSystemInstruction,
  getTextSystemInstruction,
} from '../services/prompts.js';

describe('mock analyzer category/assumption', () => {
  it('classifies hand-shaken tea as drink with a baseline assumption', async () => {
    const res = await mockAnalyzeText(
      { text: '珍珠奶茶', locale: 'zh-TW' },
      0
    );
    expect(res.category).toBe('drink');
    expect(res.assumption).toContain('全糖');
    expect(FoodAnalysisResponseSchema.parse(res).category).toBe('drink');
  });

  it('classifies bento as two_dish', async () => {
    const res = await mockAnalyzeText({ text: '雞腿便當', locale: 'zh-TW' }, 0);
    expect(res.category).toBe('two_dish');
    expect(res.assumption).toContain('正常飯量');
  });

  it('routes nutrition label photos to the label branch', async () => {
    const res = await mockAnalyzePhoto(
      {
        imageBase64: 'aGVsbG8=',
        mimeType: 'image/jpeg',
        note: '營養標示',
        locale: 'zh-TW',
      },
      0
    );
    expect(res.resultType).toBe('label');
    expect(res.sourceKind).toBe('photo_label');
  });

  it('defaults unknown meals to other', async () => {
    const res = await mockAnalyzeText({ text: '神秘料理', locale: 'en' }, 0);
    expect(res.category).toBe('other');
    expect(res.assumption).toBeTruthy();
  });
});

describe('prompts request category and baseline assumption', () => {
  it('photo and text instructions cover category + baseline rules', () => {
    for (const instruction of [
      getPhotoSystemInstruction('zh-TW'),
      getTextSystemInstruction('en'),
    ]) {
      expect(instruction).toContain('"category"');
      expect(instruction).toContain('two_dish');
      expect(instruction).toContain('full sugar, medium cup');
      expect(instruction).toContain('normal rice portion');
      expect(instruction).toContain('"assumption"');
    }
  });
});
