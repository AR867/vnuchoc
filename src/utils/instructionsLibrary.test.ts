import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_INSTRUCTIONS,
  INSTRUCTION_CATEGORIES,
  SERVICES_CATALOG,
  getInstructionsByCategory,
  getInstructionsByService,
  getServicesByCategory,
  getRelatedInstructions,
  doesInstructionMatchService,
  doesInstructionMatchCategory,
} from '../data/instructions/index.ts';

describe('Instructions Library & Services Catalog Integrity', () => {
  it('contains all 13 service categories A through M (including G, H, I, J, K)', () => {
    assert.equal(INSTRUCTION_CATEGORIES.length, 13);
    const expectedLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'];
    const actualLetters = INSTRUCTION_CATEGORIES.map((c) => c.letter);
    assert.deepEqual(actualLetters, expectedLetters);

    const categoryMap = new Map(INSTRUCTION_CATEGORIES.map((c) => [c.letter, c.id]));
    assert.equal(categoryMap.get('G'), 'yandex');
    assert.equal(categoryMap.get('H'), 'smartphones');
    assert.equal(categoryMap.get('I'), 'security');
    assert.equal(categoryMap.get('J'), 'health');
    assert.equal(categoryMap.get('K'), 'pensions');
  });

  it('has a comprehensive catalog of services across all 13 categories without duplicates', () => {
    assert.ok(
      SERVICES_CATALOG.length >= 90,
      `Expected at least 90 services, got ${SERVICES_CATALOG.length}`
    );

    const seenServiceIds = new Set<string>();
    for (const s of SERVICES_CATALOG) {
      assert.ok(!seenServiceIds.has(s.id), `Duplicate service ID: ${s.id}`);
      seenServiceIds.add(s.id);
    }

    for (const cat of INSTRUCTION_CATEGORIES) {
      const catServices = getServicesByCategory(cat.id);
      assert.ok(
        catServices.length > 0,
        `Category ${cat.id} (${cat.name}) should have at least 1 service`
      );
    }
  });

  it('includes all required services across Categories A through K', () => {
    const requiredServiceIds = [
      // Category G: Search, Browsers & Email
      'yandex-browser',
      'google-chrome',
      'yandex-search',
      'google-search',
      'yandex-mail',
      'gmail',
      'mail-ru',
      'vk-mail',
      'rambler-mail',
      'yandex-disk',
      'cloud-mail-ru',
      // Category H: Smartphones & Digital Literacy
      'android-device',
      'iphone-device',
      'wifi-mobile-internet',
      'app-install-update',
      'app-permissions',
      'phone-storage',
      'phone-backup',
      'font-display-size',
      'accessibility-vision-hearing',
      // Category I: Security
      'security-hub',
      'kaspersky',
      'account-protection',
      'suspicious-calls-sms',
      'phishing-protection',
      'remote-access-protection',
      'family-scam-protection',
      'account-recovery',
      'emergency-after-scam',
      // Category J: Health & Everyday Life
      'official-doctor-booking',
      'doctor-booking',
      'emias',
      'medical-orgs-search',
      'family-videocall',
      'official-medicine-info',
      'everyday-phone-tools',
      'chestny-znak',
      'apteka-ru',
      'sberhealth',
      // Category K: Documents, Pensions & Social Support
      'pension-official-info',
      'sfr',
      'sfr-appeal',
      'social-benefits-search',
      'application-status-check',
      'svo-support-services',
      // Core Russian services across A-F, L-M
      'gosuslugi',
      'gosuslugi-dom',
      'regional-gosuslugi',
      'fns',
      'mfc',
      'rosreestr',
      'gosuslugi-avto',
      'sberbank',
      'tbank',
      'alfabank',
      'pochtabank',
      'vtb',
      'gazprombank',
      'sbp',
      'mir-pay',
      'ozon',
      'wildberries',
      'yandex-market',
      'megamarket',
      'yandex-go-delivery',
      'samokat',
      'kuper',
      'pyaterochka',
      'rutube',
      'vk-video',
      'kinopoisk',
      'wink',
      'ivi',
      'smotrim',
      'litres',
      'yandex-music',
      'zvuk',
      'marusya',
      'pochta',
      'cdek',
      '5post',
      'rostelecom',
      'mts',
      'beeline',
      'megafon',
      't2',
      'yandex-maps',
      '2gis',
      'yandex-go-taxi',
      'rzd',
      'tutu',
      'aeroflot',
      'avito',
      'profi',
      'domclick',
    ];

    const catalogIds = new Set(SERVICES_CATALOG.map((s) => s.id));
    for (const reqId of requiredServiceIds) {
      assert.ok(catalogIds.has(reqId), `Service ${reqId} must exist in SERVICES_CATALOG`);
    }
  });

  it('every single service in SERVICES_CATALOG has at least 1 matching full instruction', () => {
    for (const service of SERVICES_CATALOG) {
      const matchingInstructions = getInstructionsByService(service.id);
      assert.ok(
        matchingInstructions.length >= 1,
        `Service "${service.name}" (${service.id}) has 0 matching instructions!`
      );
    }
  });

  it('every instruction has complete required fields, step descriptions, and unique IDs', () => {
    assert.ok(
      ALL_INSTRUCTIONS.length >= 105,
      `Expected at least 105 instructions, got ${ALL_INSTRUCTIONS.length}`
    );

    const seenIds = new Set<string>();
    const validCategoryIds = new Set(INSTRUCTION_CATEGORIES.map((c) => c.id));

    for (const inst of ALL_INSTRUCTIONS) {
      assert.ok(!seenIds.has(inst.id), `Duplicate instruction ID found: ${inst.id}`);
      seenIds.add(inst.id);

      assert.ok(inst.title.length > 5, `Instruction ${inst.id} has empty or too short title`);
      assert.ok(
        inst.description.length > 10,
        `Instruction ${inst.id} has empty or too short description`
      );
      assert.ok(
        Boolean(inst.categoryId && validCategoryIds.has(inst.categoryId)),
        `Instruction ${inst.id} has invalid categoryId: ${inst.categoryId}`
      );
      assert.ok(
        inst.prerequisites.length > 5,
        `Instruction ${inst.id} is missing prerequisites`
      );
      assert.ok(
        inst.steps.length >= 3,
        `Instruction ${inst.id} should have at least 3 steps, got ${inst.steps.length}`
      );
      for (const step of inst.steps) {
        assert.ok(step.title.length >= 3, `Instruction ${inst.id} has step with empty title`);
        assert.ok(
          step.description.length >= 10,
          `Instruction ${inst.id} has step with empty description`
        );
        assert.ok(
          Boolean(step.screenVisual && step.screenVisual.length >= 5),
          `Instruction ${inst.id} step "${step.title}" is missing screenVisual`
        );
      }
      assert.ok(
        inst.commonMistakes.length >= 5,
        `Instruction ${inst.id} should have commonMistakes`
      );
      assert.ok(
        (inst.securityTips || '').length >= 5,
        `Instruction ${inst.id} should have securityTips`
      );
      assert.ok(
        inst.troubleshooting.length >= 5,
        `Instruction ${inst.id} should have troubleshooting`
      );
      assert.ok(
        inst.shortSummary && inst.shortSummary.length >= 2,
        `Instruction ${inst.id} should have shortSummary items`
      );
      assert.ok(
        Boolean(inst.verifiedDate && inst.verifiedDate.length >= 3),
        `Instruction ${inst.id} should have verifiedDate`
      );
      assert.ok(
        Boolean(inst.sourceLabel && inst.sourceLabel.length >= 3),
        `Instruction ${inst.id} should have sourceLabel`
      );
    }
  });

  it('every category has instructions and cross-category matching works', () => {
    for (const cat of INSTRUCTION_CATEGORIES) {
      const instructions = getInstructionsByCategory(cat.id);
      assert.ok(
        instructions.length >= 2,
        `Category ${cat.id} (${cat.name}) should have at least 2 instructions`
      );
      assert.ok(
        doesInstructionMatchCategory(instructions[0], cat.id),
        `doesInstructionMatchCategory should match instruction in ${cat.id}`
      );
    }

    const firstInst = ALL_INSTRUCTIONS[0];
    const related = getRelatedInstructions(firstInst);
    assert.ok(related.length > 0, 'Should return at least 1 related instruction');
    assert.ok(
      !related.some((r) => r.id === firstInst.id),
      'Related instructions should not include the instruction itself'
    );
  });

  it('verifies new instructions for Categories G, H, I, J, K match their services accurately', () => {
    const newServicesToTest = [
      'google-chrome',
      'google-search',
      'gmail',
      'android-device',
      'iphone-device',
      'wifi-mobile-internet',
      'app-install-update',
      'app-permissions',
      'phone-storage',
      'phone-backup',
      'font-display-size',
      'accessibility-vision-hearing',
      'account-protection',
      'suspicious-calls-sms',
      'phishing-protection',
      'remote-access-protection',
      'family-scam-protection',
      'account-recovery',
      'emergency-after-scam',
      'official-doctor-booking',
      'medical-orgs-search',
      'family-videocall',
      'official-medicine-info',
      'everyday-phone-tools',
      'pension-official-info',
      'sfr-appeal',
      'social-benefits-search',
      'application-status-check',
      'svo-support-services',
    ];

    for (const serviceId of newServicesToTest) {
      const matched = getInstructionsByService(serviceId);
      assert.ok(
        matched.length >= 1,
        `Expected at least 1 instruction for new service ${serviceId}, got ${matched.length}`
      );
      assert.ok(doesInstructionMatchService(matched[0], serviceId));
    }
  });

  it('verifies December 2026 update services and instructions (128 instructions across 134 services)', () => {
    assert.ok(
      ALL_INSTRUCTIONS.length >= 125,
      `Expected at least 125 instructions after December 2026 update, got ${ALL_INSTRUCTIONS.length}`
    );
    assert.ok(
      SERVICES_CATALOG.length >= 130,
      `Expected at least 130 services after December 2026 update, got ${SERVICES_CATALOG.length}`
    );

    const newDec2026Services = [
      'rabota-rossii',
      'electronic-work-book',
      'electronic-medical-records',
      'bank-operations-guide',
      'fake-bank-protection',
      'dns-shop',
      'mvideo',
      'lemanapro',
      'vseinstrumenti',
      'detmir',
      'perekrestok',
      'yandex-eda',
      'pobeda-aero',
      'citydrive',
      'delimobil',
      'yandex-id',
      'vk-music',
      'vk-messenger',
      'gis-zhkh',
      'dom-rf',
      'scan-send-document',
      'notifications-setup',
      'find-lost-phone',
      'fines-and-duties',
    ];

    for (const srvId of newDec2026Services) {
      const matched = getInstructionsByService(srvId);
      assert.ok(
        matched.length >= 1,
        `December 2026 service "${srvId}" must have at least 1 matching instruction`
      );
    }

    const newInstructionsCount = ALL_INSTRUCTIONS.filter((i) => i.isNew).length;
    assert.ok(
      newInstructionsCount >= 20,
      `Expected at least 20 instructions marked with isNew: true, got ${newInstructionsCount}`
    );
  });
});
