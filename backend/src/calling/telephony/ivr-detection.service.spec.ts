/**
 * T079 — IvrDetectionService unit tests (no DB required)
 */
import { IvrDetectionService } from './ivr-detection.service';
import { ConfigService } from '@nestjs/config';

function makeService(ivrKeywordList?: string): IvrDetectionService {
  const mockConfig = {
    get: (key: string): string | undefined => {
      if (key === 'IVR_KEYWORD_LIST') return ivrKeywordList;
      return undefined;
    },
  } as unknown as ConfigService;
  return new IvrDetectionService(mockConfig);
}

describe('IvrDetectionService', () => {
  describe('default patterns', () => {
    let service: IvrDetectionService;

    beforeEach(() => {
      service = makeService();
    });

    it('classifies "press 1 to continue" as IVR', () => {
      const result = service.detect('press 1 to continue');
      expect(result.isIvr).toBe(true);
      expect(result.matchedPhrase).toBeTruthy();
    });

    it('classifies "Hello how are you" as NOT IVR', () => {
      const result = service.detect('Hello how are you');
      expect(result.isIvr).toBe(false);
      expect(result.matchedPhrase).toBeNull();
    });

    it('classifies "para español presione dos" as IVR', () => {
      const result = service.detect('para español presione dos');
      expect(result.isIvr).toBe(true);
      expect(result.matchedPhrase).toBeTruthy();
    });

    it('returns null matchedPhrase for non-IVR transcript', () => {
      const result = service.detect('Thank you for calling, how can I help?');
      expect(result.matchedPhrase).toBeNull();
    });

    it('classifies "please hold while we connect you" as IVR', () => {
      const result = service.detect('please hold while we connect you');
      expect(result.isIvr).toBe(true);
    });

    it('classifies "your call is important to us" as IVR', () => {
      const result = service.detect('your call is important to us');
      expect(result.isIvr).toBe(true);
    });

    it('classifies "all agents are busy at the moment" as IVR', () => {
      const result = service.detect('all agents are busy at the moment');
      expect(result.isIvr).toBe(true);
    });

    it('classifies "enter your account number" as IVR', () => {
      const result = service.detect('enter your account number');
      expect(result.isIvr).toBe(true);
    });
  });

  describe('custom IVR_KEYWORD_LIST env override', () => {
    it('uses custom keywords when IVR_KEYWORD_LIST is set', () => {
      const service = makeService('custom phrase,another keyword');
      expect(service.detect('this contains custom phrase here').isIvr).toBe(true);
      expect(service.detect('another keyword detected').isIvr).toBe(true);
    });

    it('does NOT use default patterns when custom list is set', () => {
      const service = makeService('only this phrase');
      // "press 1" is a default pattern but should NOT match when overridden
      expect(service.detect('press 1 to continue').isIvr).toBe(false);
    });

    it('returns correct matchedPhrase from custom list', () => {
      const service = makeService('billing department');
      const result = service.detect('please hold for the billing department');
      expect(result.isIvr).toBe(true);
      expect(result.matchedPhrase?.toLowerCase()).toContain('billing department');
    });
  });
});
