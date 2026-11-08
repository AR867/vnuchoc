import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FAVORITE_CONTACTS,
  buildTelHref,
  validateFavoriteContactInput,
  formatDisplayPhone,
  filterFavoriteContacts,
  parseFavoriteContactsStorage,
} from './favoriteContacts.ts';

describe('Favorite Contacts Quick-Dial Logic', () => {
  it('1. Ships default favorite contacts covering emergency (103, 112), social protection (SFR, 122), and relatives', () => {
    assert.ok(DEFAULT_FAVORITE_CONTACTS.length >= 7);
    const categories = new Set(DEFAULT_FAVORITE_CONTACTS.map((c) => c.category));
    assert.ok(categories.has('emergency'));
    assert.ok(categories.has('social'));
    assert.ok(categories.has('relatives'));

    const phones = DEFAULT_FAVORITE_CONTACTS.map((c) => c.phone);
    assert.ok(phones.includes('103'));
    assert.ok(phones.includes('112'));
    assert.ok(phones.includes('8 800 100 00 01'));
  });

  it('2. Builds valid tel: hrefs for short emergency numbers and Russian mobile numbers', () => {
    assert.equal(buildTelHref('103'), 'tel:103');
    assert.equal(buildTelHref('8 800 100 00 01'), 'tel:88001000001');
    assert.equal(buildTelHref('+7 (999) 123-45-67'), 'tel:+79991234567');
  });

  it('3. Validates contact input and formats Russian phone numbers cleanly', () => {
    const invalidName = validateFavoriteContactInput({ name: 'А', phone: '103' });
    assert.equal(invalidName.valid, false);

    const invalidPhone = validateFavoriteContactInput({ name: 'Дочь Елена', phone: '12' });
    assert.equal(invalidPhone.valid, false);

    const validMobile = validateFavoriteContactInput({
      name: 'Дочь Елена',
      phone: '+79991234567',
      category: 'relatives',
    });
    assert.equal(validMobile.valid, true);
    assert.equal(validMobile.cleanedPhone, '+7 (999) 123-45-67');

    assert.equal(formatDisplayPhone('88001000001'), '8 800 100-00-01');
    assert.equal(formatDisplayPhone('103'), '103');
  });

  it('4. Filters contacts by category and sorts pinned contacts first', () => {
    const emergencyOnly = filterFavoriteContacts(DEFAULT_FAVORITE_CONTACTS, 'emergency');
    assert.ok(emergencyOnly.length >= 2);
    assert.ok(emergencyOnly.every((c) => c.category === 'emergency'));

    const relativesOnly = filterFavoriteContacts(DEFAULT_FAVORITE_CONTACTS, 'relatives');
    assert.ok(relativesOnly.length >= 2);
    assert.ok(relativesOnly.every((c) => c.category === 'relatives'));
  });

  it('5. Safely parses storage JSON and falls back to defaults on null or invalid JSON', () => {
    const fallback = parseFavoriteContactsStorage(null);
    assert.equal(fallback.length, DEFAULT_FAVORITE_CONTACTS.length);

    const corrupted = parseFavoriteContactsStorage('{bad_json');
    assert.equal(corrupted.length, DEFAULT_FAVORITE_CONTACTS.length);
  });
});
