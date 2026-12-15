# Frontend redesign «Лента лекции»: plan

Source: the approved canvas «DärisAI — макеты редизайна» (26 boards, version
1797237653-e7b0). The code adapts the canvas; it does not copy it pixel for pixel.

## What carries over from the canvas

- One white header everywhere:
  - logo on the left;
  - sections in a mint segmented control, the current section white with a berry icon;
  - language, theme and an account menu (with «Выйти») on the right.
  - Public pages show Главная, Мои материалы and Приватность. Professors see Лекции and Курсы.
  - The projector screen keeps its own dark chrome.
- Breadcrumbs instead of the scattered «Назад» links.
- Lecture tabs: Эфир, Итоги, Рекомендации. Итоги opens once the lecture has started (the timeline exists while it runs); Рекомендации stays disabled until it ends.
- «Лекции»:
  - a live block when a lecture is running;
  - one table with an «Итог» column (duration, signals, and the people who signalled: the list endpoint has no count of everyone who joined);
  - a courses aside;
  - «Новая лекция» in a dialog.
- «Курсы» is a section of its own (`/courses`, `/courses/[courseId]`) with tabs Лекции курса, История курса.
- Live:
  - the state of the room is a big phrase next to the orb, and the numbers form one sentence;
  - the join card shows the QR and «Показать на экране»;
  - «Завершить лекцию» is a secondary button.
- Results:
  - opens with one sentence, then the moments list;
  - then a line chart by minute, with rose bands for the moments and a hover tooltip;
  - one berry call to action at the bottom.
- Student:
  - the signal screen lists the student's own marks as rose time pills;
  - «Не понимаю» is the one name of the button everywhere.
- Colour rules:
  - berry #912F56 fills only the main action of a screen;
  - blue #2F5F94 is only the signal line;
  - rose shows moments and room states: rising #EB79A2, clarification #E0407C, few signals green, insufficient participation grey;
  - control borders have at least 3:1 contrast (#7D9798).
- Controls are 44 px on desktop and 52 px on phones; radii are 12 and 14 px.
- Geologica with tabular figures everywhere; no monospace for numbers.
- Product copy uses plain names, not code names:
  - Ripple → «Состояние аудитории»;
  - Signal → «Не понимаю»;
  - BriefNext → «Рекомендации»;
  - Replay → «Разбор»;
  - Handoff → «Задание к семинару».

## What stays from the current frontend

- The mint and rose page wash (`.app-page`) and the tinted hero (`.app-hero`).
- The berry gradient on primary buttons, and the berry gradient cards:
  - the landing join card;
  - the live invitation card;
  - the recommendations card.
- The dotted texture behind the live workspace and the landing doodles.
- The breathing `RippleOrb` with its radial gradient; only its state colours change.
- The signal button with its radial gradients, and every screen's request, session and offline logic. The redesign is presentational: no data flow or token handling changes.

## Deliberately not in this change

- **Groups.** The backend has no group field yet, and a group needs a privacy review (a group is shown only from 3 participants). The results chart is one series until then.
- **«ИИ в курсе» as a course setting.** Concept autonomy is read and written per lecture (`/settings/autonomy/[lectureId]`), so it stays a lecture-level link.
- **The live minute strip from the canvas.** The live screen gets Ripple only; a strip needs history the socket does not send.
- **Moment pills in the lectures table.** They need one summary request per lecture; the table shows duration, participants and signals.

## Steps

1. Tokens, Tailwind colours, button sizes, white header style.
2. Shared shell:
   - `AppHeader` (public, professor and minimal variants), `AccountMenu`, `SegmentedNav`;
   - `Breadcrumbs`, `LectureTabs`, `MomentPills`;
   - new `shell` dictionary in EN/RU/KK.
3. Professor:
   - Lectures, Courses, Course lectures;
   - Live, Results;
   - the headers of Brief, Cohort and Autonomy.
4. Student and public:
   - signal screen, join, landing header;
   - library, replay, handoff, privacy, status, login.
5. Copy fixes:
   - the KK join copy promised anonymity («Анонимді қосылу»), which AGENTS.md forbids;
   - code names in RU/KK;
   - the KK dark theme was named «Тыныш».
6. Tests updated for the new structure, new tests for the shell; lint, typecheck, test, build.
