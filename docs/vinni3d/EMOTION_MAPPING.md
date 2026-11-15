# Vinni 3D · соответствие 100 эмоций реестра и 3D-персонажа

Файл создаётся скриптом `scripts/vinni3d-emotion-table.ts` из живого реестра (`src/utils/vinniEmotions100.ts`) и кода
`VinniEmotionController.ts`; вручную его править не нужно.

**Как эмоция реестра становится движением 3D-модели**

| Поле реестра | Что делает на модели |
|---|---|
| `eyeVariant` (15) | веки, брови, взгляд, прищур, щёки, румянец (`EYE_RECIPES`) |
| `mouthVariant` (12) | форма рта через блендшейпы: улыбка, смех, «О», зевок, усмешка… (`MOUTH_RECIPES`) |
| `baseState` (23) | поза корпуса, рук, кистей, ног, головы (`BASE_RECIPES`); жест при старте: wave/greeting → «машет», celebration → «празднует», dance → «танцует» |
| `motionPattern` (10) | характер движения, пока эмоция держится (`MOTION_PATTERNS`) |
| `headTiltDeg`, `bodyFloatPx`, `leftArmAngleDeg`, `rightArmAngleDeg` | свои небольшие смещения записи (наклон головы, высота, подъём рук) |
| `particleSymbol` (75 символов) | вид эффекта: сердца, искры, голограмма, кольцо, щит, предупреждение, конфетти, «zzz»… (`SYMBOL_EFFECT`) |
| `auraColor`, `chestGlowColor` | оттенок эффектов |
| `group` | яркость свечения, румянец, запасной эффект |
| `priority`, `cooldownMs` | приоритет, перезарядка, очередь (`EmotionController`) |

Столбец «ближайшая» — расстояние до самой похожей из остальных 99 эмоций (по ~70 каналам позы, в долях диапазона канала).
Минимум по всем сотне: **0.080**, медиана: **0.382**. Тест требует ≥ 0,05 для каждой пары.

| № | Эмоция | baseState | Глаза | Рот | Движение | Жест | Эффект | Руки L / R | Наклон головы | Свечение | Приоритет/кулдаун | Ближайшая |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Радость | happy | happy_arc | wide_grin | joy_bounce | — | sparkles ✨ | 0.06 / 0.44 | -0.11 | 0.85 | 2/3500 | 0.24 |
| 2 | Восторг | excited | star_sparkle | wide_grin | celebrate_hop | — | sparkles 🌟 | 0.96 / 1.13 | -0.08 | 1.00 | 2/3500 | 0.37 |
| 3 | Улыбка | happy | soft_smile | gentle_smile | float_calm | — | hearts 💙 | 0.17 / 0.12 | -0.05 | 0.85 | 2/3500 | 0.14 |
| 4 | Счастье | heart | caring_heart | wide_grin | warm_sway | — | hearts 💖 | 0.32 / 0.07 | 0.07 | 0.85 | 2/3500 | 0.14 |
| 5 | Смех | happy | happy_arc | laugh_open | joy_bounce | — | sparkles 😊 | 0.27 / 0.39 | 0.00 | 0.85 | 2/3500 | 1.04 |
| 6 | Дружелюбие | greeting | soft_smile | warm_grin | gentle_nod | waving | wave 🤝 | 0.07 / 0.48 | 0.03 | 0.85 | 2/3500 | 0.32 |
| 7 | Приветствие | wave | happy_arc | wide_grin | wave_greeting | waving | wave 👋 | 0.13 / -0.18 | 0.05 | 0.85 | 2/3500 | 0.18 |
| 8 | Прощание | wave | soft_smile | gentle_smile | wave_greeting | waving | wave 🕊️ | 0.18 / -0.34 | 0.08 | 0.85 | 2/3500 | 0.33 |
| 9 | Благодарность | heart | gentle_care | warm_grin | gentle_nod | — | wave 🙏 | 0.58 / 0.43 | 0.21 | 0.85 | 2/3500 | 0.36 |
| 10 | Любопытство | curious | curious_tilt | curious_o | curious_tilt | — | holo 🔍 | 0.28 / -0.07 | 0.20 | 0.85 | 2/3500 | 0.74 |
| 11 | Интерес | curious | wide_open | gentle_smile | attentive_lean | — | holo 💡 | 0.34 / -0.23 | 0.07 | 0.70 | 2/3500 | 0.25 |
| 12 | Удивление | surprised | wide_open | surprised_o | joy_bounce | — | burst 😮 | 0.46 / 0.84 | -0.05 | 0.70 | 2/3500 | 0.68 |
| 13 | Изумление | excited | star_sparkle | surprised_o | celebrate_hop | — | sparkles 🌠 | 0.96 / 1.13 | -0.03 | 1.00 | 2/3500 | 0.81 |
| 14 | Задумчивость | thinking | thoughtful_up | thoughtful_line | float_calm | — | holo 💭 | -0.08 / 0.32 | 0.00 | 0.70 | 2/3500 | 0.93 |
| 15 | Сосредоточенность | scan | focused_narrow | calm_line | attentive_lean | — | ring 🎯 | -0.03 / -0.28 | 0.03 | 0.70 | 2/3500 | 0.26 |
| 16 | Обдумывание | thinking | thoughtful_up | curious_o | warm_sway | — | holo 📘 | 0.02 / 0.59 | 0.05 | 0.70 | 2/3500 | 0.66 |
| 17 | Сомнение | curious | curious_tilt | thoughtful_line | curious_tilt | — | holo 🤔 | 0.07 / -0.02 | 0.39 | 0.70 | 2/3500 | 0.56 |
| 18 | Непонимание | curious | wide_open | curious_o | curious_tilt | — | holo ❓ | 0.13 / -0.18 | 0.26 | 0.70 | 2/3500 | 0.68 |
| 19 | Смущение | happy | soft_smile | apologetic_curve | warm_sway | — | bloom 🌸 | 0.43 / -0.09 | -0.11 | 0.70 | 2/3500 | 0.50 |
| 20 | Скромность | idle | soft_smile | gentle_smile | gentle_nod | — | aura 🌿 | 0.23 / 0.08 | -0.08 | 0.70 | 2/3500 | 0.14 |
| 21 | Уверенность | encouraging | proud_shine | warm_grin | gentle_nod | — | shield 🛡️ | 0.28 / 1.23 | -0.05 | 0.95 | 2/3500 | 0.28 |
| 22 | Спокойствие | idle | calm_round | gentle_smile | deep_breathe | — | aura 🌊 | 0.34 / -0.23 | -0.03 | 0.60 | 2/3500 | 0.48 |
| 23 | Умиротворение | sit | soft_smile | gentle_smile | deep_breathe | — | wave 🕊️ | -0.04 / 0.34 | 0.00 | 0.60 | 2/3500 | 0.16 |
| 24 | Поддержка | encouraging | gentle_care | encouraging_smile | gentle_nod | — | hearts 🤗 | -0.14 / 1.33 | 0.03 | 0.60 | 2/3500 | 0.13 |
| 25 | Сочувствие | heart | gentle_care | calm_line | warm_sway | — | hearts 💙 | 0.27 / 0.22 | 0.15 | 0.60 | 2/3500 | 0.38 |
| 26 | Забота | heart | caring_heart | warm_grin | warm_sway | — | aura ☕ | 0.32 / 0.07 | 0.18 | 0.60 | 2/3500 | 0.30 |
| 27 | Нежность | heart | soft_smile | gentle_smile | float_calm | — | hearts 💞 | 0.37 / 0.49 | 0.21 | 0.60 | 2/3500 | 0.43 |
| 28 | Теплота | happy | gentle_care | warm_grin | warm_sway | — | bloom ☀️ | 0.32 / 0.23 | -0.11 | 0.60 | 2/3500 | 0.60 |
| 29 | Внимательность | listening | attentive_scan | gentle_smile | attentive_lean | — | ring 👂 | 0.13 / 0.62 | 0.04 | 0.60 | 2/3500 | 0.58 |
| 30 | Сопереживание | heart | patient_warm | gentle_smile | gentle_nod | — | hearts 🤍 | 0.53 / 0.01 | 0.05 | 0.60 | 2/3500 | 0.15 |
| 31 | Воодушевление | encouraging | star_sparkle | wide_grin | joy_bounce | — | trails 🚀 | 0.23 / 1.38 | -0.03 | 1.00 | 2/3500 | 1.00 |
| 32 | Мотивация | encouraging | proud_shine | encouraging_smile | gentle_nod | — | trails 💪 | 0.28 / 1.23 | 0.00 | 0.95 | 2/3500 | 0.28 |
| 33 | Гордость | celebration | proud_shine | wide_grin | stretch_up | celebrating | achievement 🏅 | 2.74 / 2.17 | 0.03 | 0.95 | 2/3500 | 0.32 |
| 34 | Радость за пользователя | celebration | happy_arc | wide_grin | celebrate_hop | celebrating | confetti 🎉 | 2.21 / 2.59 | 0.05 | 0.95 | 2/3500 | 0.27 |
| 35 | Праздничное настроение | dance | star_sparkle | wide_grin | celebrate_hop | dancing | snow 🎄 | 1.26 / 0.93 | 0.08 | 1.00 | 2/3500 | 0.37 |
| 36 | Ожидание | idle | calm_round | gentle_smile | float_calm | — | ring ⏳ | -0.08 / -0.13 | 0.11 | 0.95 | 2/3500 | 0.51 |
| 37 | Предвкушение | play | star_sparkle | warm_grin | joy_bounce | — | sparkles ✨ | 0.97 / 0.12 | -0.23 | 1.00 | 2/3500 | 0.41 |
| 38 | Игривость | play | curious_tilt | wide_grin | warm_sway | — | confetti 🎈 | 1.02 / 0.54 | -0.04 | 0.95 | 2/3500 | 0.49 |
| 39 | Веселье | dance | happy_arc | laugh_open | celebrate_hop | dancing | music 🎶 | 1.47 / 0.88 | -0.05 | 0.95 | 2/3500 | 1.26 |
| 40 | Лёгкая шутливость | happy | curious_tilt | warm_grin | gentle_nod | — | sparkles 😉 | 0.38 / 0.07 | 0.13 | 0.95 | 2/3500 | 0.49 |
| 41 | Сонливость | sleeping | sleepy_half | calm_line | deep_breathe | — | zzz 🌙 | 0.18 / -0.34 | 0.00 | 0.30 | 2/3500 | 0.55 |
| 42 | Зевание | sleeping | closed_rest | yawn_oval | stretch_up | — | zzz 💤 | 0.23 / 0.08 | 0.03 | 0.30 | 2/3500 | 1.29 |
| 43 | Усталость | sit | sleepy_half | calm_line | deep_breathe | — | aura 🍃 | 0.43 / 0.08 | 0.05 | 0.35 | 2/3500 | 0.55 |
| 44 | Отдых | sit | closed_rest | gentle_smile | deep_breathe | — | aura 🛋️ | 0.49 / -0.08 | 0.08 | 0.35 | 2/3500 | 1.29 |
| 45 | Пробуждение | stand | wide_open | gentle_smile | stretch_up | — | bloom 🌅 | -0.07 / 0.31 | 0.11 | 0.35 | 2/3500 | 0.58 |
| 46 | Потягивание | stand | happy_arc | warm_grin | stretch_up | — | bloom ☀️ | -0.02 / 0.15 | -0.11 | 0.35 | 2/3500 | 0.75 |
| 47 | Небольшая лень | sit | sleepy_half | gentle_smile | warm_sway | — | aura ☁️ | 0.07 / 0.02 | -0.08 | 0.35 | 2/3500 | 0.57 |
| 48 | Расслабленность | sit | soft_smile | gentle_smile | float_calm | — | aura 🍵 | 0.12 / -0.13 | -0.05 | 0.35 | 2/3500 | 0.38 |
| 49 | Восстановление энергии | play | proud_shine | warm_grin | deep_breathe | — | glowPulse 🔋 | 1.02 / 0.54 | -0.15 | 0.95 | 2/3500 | 0.41 |
| 50 | Ночной режим | sleeping | sleepy_half | gentle_smile | float_calm | — | zzz 🌌 | 0.07 / -0.02 | 0.00 | 0.30 | 2/3500 | 0.57 |
| 51 | Осторожность | scan | focused_narrow | calm_line | attentive_lean | — | shield 🛡️ | 0.13 / -0.18 | 0.03 | 0.90 | 5/1500 | 0.18 |
| 52 | Волнение | curious | wide_open | thoughtful_line | gentle_nod | — | aura 💧 | 0.18 / -0.34 | 0.20 | 0.90 | 5/1500 | 0.78 |
| 53 | Тревожность | scan | attentive_scan | thoughtful_line | attentive_lean | — | warning ⚠️ | 0.23 / 0.08 | 0.08 | 0.90 | 5/1500 | 0.30 |
| 54 | Серьёзность | scan | focused_narrow | calm_line | float_calm | — | shield 🔒 | 0.28 / -0.07 | 0.11 | 0.90 | 5/1500 | 0.18 |
| 55 | Предупреждение | scan | attentive_scan | surprised_o | attentive_lean | — | warning 🚨 | 0.34 / -0.23 | -0.11 | 0.90 | 5/1500 | 0.87 |
| 56 | Внимание | listening | wide_open | calm_line | gentle_nod | — | holo 📌 | -0.19 / 0.99 | 0.04 | 0.90 | 5/1500 | 1.05 |
| 57 | Обеспокоенность | heart | gentle_care | thoughtful_line | warm_sway | — | hearts 💙 | 0.21 / 0.38 | 0.05 | 0.90 | 5/1500 | 0.38 |
| 58 | Реакция на опасность | scan | attentive_scan | calm_line | attentive_lean | — | warning 🛑 | -0.08 / -0.13 | -0.03 | 0.90 | 5/1500 | 0.30 |
| 59 | Облегчение | happy | soft_smile | gentle_smile | deep_breathe | — | aura 🌿 | 0.22 / -0.03 | 0.00 | 0.90 | 5/1500 | 0.47 |
| 60 | Успокоение | encouraging | patient_warm | encouraging_smile | warm_sway | — | wave 🕊️ | 0.02 / 1.44 | 0.03 | 0.90 | 5/1500 | 0.35 |
| 61 | Извинение | heart | gentle_care | apologetic_curve | gentle_nod | — | wave 🙏 | 0.42 / 0.33 | 0.15 | 0.60 | 2/3500 | 0.38 |
| 62 | Раскаяние | sit | patient_warm | apologetic_curve | warm_sway | — | hearts 💙 | 0.28 / -0.03 | 0.08 | 0.60 | 2/3500 | 0.63 |
| 63 | Терпение | idle | patient_warm | gentle_smile | deep_breathe | — | ring ⏳ | 0.18 / -0.34 | 0.11 | 0.60 | 2/3500 | 0.47 |
| 64 | Ожидание ответа | listening | calm_round | gentle_smile | float_calm | — | ring 💬 | 0.23 / 0.88 | 0.01 | 0.60 | 2/3500 | 0.58 |
| 65 | Реакция на ошибку | encouraging | gentle_care | encouraging_smile | gentle_nod | — | holo 🔧 | 0.28 / 1.23 | -0.08 | 0.60 | 2/3500 | 0.13 |
| 66 | Реакция на успех | celebration | happy_arc | wide_grin | celebrate_hop | celebrating | achievement ✅ | 2.74 / 2.17 | -0.05 | 0.60 | 2/3500 | 0.09 |
| 67 | Реакция на достижение | celebration | star_sparkle | wide_grin | celebrate_hop | celebrating | achievement 🏆 | 2.21 / 2.59 | -0.03 | 1.00 | 2/3500 | 0.08 |
| 68 | Реакция на новое открытие | excited | star_sparkle | surprised_o | joy_bounce | — | holo 💡 | 0.96 / 1.13 | 0.00 | 1.00 | 2/3500 | 1.21 |
| 69 | Реакция на похвалу | heart | caring_heart | wide_grin | warm_sway | — | hearts 💖 | 0.27 / 0.22 | 0.13 | 0.60 | 2/3500 | 0.15 |
| 70 | Реакция на подарок | jump | star_sparkle | wide_grin | celebrate_hop | — | confetti 🎁 | 2.17 / 1.92 | 0.05 | 1.00 | 2/3500 | 0.60 |
| 71 | Реакция на касание | happy | happy_arc | warm_grin | joy_bounce | — | ring 👆 | 0.27 / 0.39 | 0.08 | 0.80 | 3/3500 | 0.33 |
| 72 | Реакция на поглаживание | heart | caring_heart | gentle_smile | warm_sway | — | hearts 💙 | 0.42 / 0.33 | 0.21 | 0.80 | 3/3500 | 0.33 |
| 73 | Реакция на голос | listening | attentive_scan | curious_o | attentive_lean | — | holo 🎙️ | 0.13 / 0.62 | 0.01 | 0.80 | 3/3500 | 0.70 |
| 74 | Реакция на имя Винни | greeting | star_sparkle | wide_grin | wave_greeting | waving | holo 🤖 | 0.18 / 0.16 | -0.08 | 1.00 | 3/3500 | 0.57 |
| 75 | Реакция на фотографию | scan | attentive_scan | gentle_smile | attentive_lean | — | holo 📷 | 0.23 / 0.08 | -0.05 | 0.80 | 3/3500 | 0.60 |
| 76 | Реакция на вопрос | thinking | thoughtful_up | gentle_smile | gentle_nod | — | holo ❓ | 0.28 / 0.38 | -0.03 | 0.80 | 3/3500 | 0.66 |
| 77 | Реакция на обучение | hologram_interaction | proud_shine | warm_grin | gentle_nod | — | holo 🎓 | 0.34 / 0.67 | 0.00 | 0.95 | 3/3500 | 0.40 |
| 78 | Реакция на просмотр видео | curious | wide_open | gentle_smile | attentive_lean | — | holo 🎬 | -0.19 / 0.19 | 0.18 | 0.80 | 3/3500 | 0.25 |
| 79 | Реакция на завершение урока | celebration | star_sparkle | wide_grin | celebrate_hop | celebrating | sparkles 🌟 | 2.26 / 2.43 | 0.05 | 1.00 | 3/3500 | 0.08 |
| 80 | Реакция на напоминание | wave | wide_open | warm_grin | gentle_nod | waving | ring ⏰ | -0.08 / -0.13 | 0.08 | 0.80 | 3/3500 | 0.35 |
| 81 | Реакция на семейное сообщение | heart | caring_heart | wide_grin | warm_sway | — | hearts 👨‍👩‍👧 | 0.32 / 0.07 | 0.21 | 0.75 | 2/3500 | 0.14 |
| 82 | Реакция на звонок | wave | happy_arc | wide_grin | wave_greeting | waving | ring 📞 | 0.02 / 0.14 | -0.11 | 0.75 | 2/3500 | 0.13 |
| 83 | Реакция на возвращение пользователя | greeting | happy_arc | wide_grin | wave_greeting | waving | hearts 🏡 | 0.07 / 0.48 | -0.08 | 0.75 | 2/3500 | 0.13 |
| 84 | Реакция на долгое отсутствие | heart | caring_heart | warm_grin | celebrate_hop | — | hearts 🤗 | 0.48 / 0.17 | 0.05 | 0.75 | 2/3500 | 0.36 |
| 85 | Реакция на новый день | greeting | star_sparkle | wide_grin | stretch_up | waving | bloom ☀️ | 0.18 / 0.16 | -0.03 | 1.00 | 2/3500 | 0.48 |
| 86 | Реакция на вечер | sit | soft_smile | gentle_smile | warm_sway | — | bloom 🌆 | 0.38 / 0.23 | 0.00 | 0.75 | 2/3500 | 0.38 |
| 87 | Реакция на праздник | celebration | star_sparkle | wide_grin | celebrate_hop | celebrating | confetti 🎊 | 2.68 / 2.33 | 0.03 | 1.00 | 2/3500 | 0.10 |
| 88 | Реакция на день рождения | celebration | caring_heart | wide_grin | celebrate_hop | celebrating | confetti 🎂 | 2.74 / 2.17 | 0.05 | 0.75 | 2/3500 | 0.48 |
| 89 | Реакция на достижение пользователя | celebration | proud_shine | wide_grin | joy_bounce | celebrating | achievement 🎖️ | 2.21 / 2.59 | 0.08 | 0.95 | 2/3500 | 0.32 |
| 90 | Реакция на благодарность | heart | happy_arc | warm_grin | gentle_nod | — | hearts 💙 | 0.21 / 0.38 | 0.21 | 0.75 | 2/3500 | 0.51 |
| 91 | Реакция на просьбу о помощи | encouraging | attentive_scan | encouraging_smile | attentive_lean | — | shield 🛟 | -0.08 / 1.17 | -0.11 | 0.65 | 4/3500 | 0.50 |
| 92 | Реакция на непонимание пользователя | heart | patient_warm | encouraging_smile | gentle_nod | — | wave 🤝 | 0.32 / 0.07 | 0.02 | 0.65 | 4/3500 | 0.15 |
| 93 | Реакция на повторный вопрос | encouraging | patient_warm | warm_grin | gentle_nod | — | hearts 💙 | 0.02 / 1.44 | -0.05 | 0.65 | 4/3500 | 0.35 |
| 94 | Реакция на успешно выполненную инструкцию | celebration | happy_arc | wide_grin | celebrate_hop | celebrating | achievement 👏 | 2.47 / 2.38 | -0.03 | 0.65 | 4/3500 | 0.09 |
| 95 | Реакция на сложную задачу | thinking | focused_narrow | encouraging_smile | attentive_lean | — | holo 🧭 | 0.13 / 0.27 | 0.00 | 0.65 | 4/3500 | 0.88 |
| 96 | Реакция на отдых пользователя | sit | soft_smile | gentle_smile | deep_breathe | — | aura 🍵 | 0.33 / -0.19 | 0.03 | 0.65 | 4/3500 | 0.16 |
| 97 | Реакция на хорошее настроение | happy | happy_arc | wide_grin | joy_bounce | — | bloom 🌞 | 0.48 / 0.33 | 0.05 | 0.65 | 4/3500 | 0.24 |
| 98 | Реакция на грусть пользователя | heart | gentle_care | gentle_smile | warm_sway | — | hearts 🤍 | 0.63 / 0.28 | 0.18 | 0.65 | 4/3500 | 0.26 |
| 99 | Реакция на завершение разговора | wave | soft_smile | warm_grin | wave_greeting | waving | wave 👋 | 0.34 / -0.23 | 0.11 | 0.65 | 4/3500 | 0.33 |
| 100 | Индивидуальное адаптивное эмоциональное состояние | hologram_interaction | star_sparkle | warm_grin | float_calm | — | holo 💎 | -0.19 / 1.09 | -0.11 | 1.00 | 4/3500 | 0.40 |
