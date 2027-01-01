# TS_switcher — agent notes

Браузерное расширение: переключение вкладки между Турнирным сайтом (`rating.chgk.info`), зеркалами Печеного и сайтом Рейтинга (`rating.chgk.gg`) с конвертацией пути.

User-facing conversation: русский.

## Pointers

- Лицензии и происхождение ресурсов: `LICENSE` и `src/LICENSE` — перед распространением тем, шрифтов и графики или изменением LICENSE.

- Архитектура и границы: `docs/architecture.md` — перед сменой доменов, манифестов, правил URL.
- Соответствие страниц A2 и ТС: `docs/a2-mapping.md` — перед изменением маршрутов A2.
- Темы, источники палитр и подключение будущего CSS: `docs/popup-themes-plan.md` и раздел тем в `docs/architecture.md` — перед изменением оформления или признаков темы сайта.
- Текущее состояние: `docs/status.md` — перед продолжением открытой задачи.
- Открытая передача: `docs/handoff.md` — если задача не закрыта.
- Вход человека и краткое описание последнего релиза: `README.md`.
- Все релизы понятным пользователю языком и источник описаний выпусков для CI: `CHANGELOG.md`.
- Все релизы с техническими подробностями: `full_changelog.md`. При изменении истории обновлять оба changelog и раздел последнего релиза в README.
- Сборка: `build.py` — ZIP для Chromium и Firefox.
- Проверки: `tests/README.md` — перед изменениями поведения и выпуском.
- Решения: `docs/decisions/2026-10-01-background-state.md` — перед изменением записи настроек или времени жизни background.

## Conventions the code does not say

- Логика переключения и копирования ссылок живёт в `src/popup.js`. Обновление попапа — по `tabs`/`storage` событиям, без polling; DOM кнопок пересобирается только при смене ключа (хост/путь/видимость/fallback). Content script снимает one-shot bypass и отдаёт тему верхнего документа по соединению с попапом или options; наблюдение работает только при открытом соединении.
- Chromium: Manifest V3, `chrome.action.setIcon`. Firefox: Manifest V2 с постоянным background; смена иконки не делается (`setIcon` — no-op).
- Версия релиза `1.0.0-beta.N` упаковывается как `1.0.0.N`. `build.py` задаёт версию внутри ZIP, исходные manifest не меняет и понижение версии отвергает.
- Записи `Settings` проходят через единую очередь background (`initializeBackground`); UI отправляет частичные изменения runtime-сообщением. Прямые записи общего объекта из UI возвращают гонки.
- Кнопки switch/copy только при точном соответствии path (`Sites.hasExactPath`): главная, player/tournament/team, либо TS↔TS / A2↔A2 (общий path). Иначе кнопок «на главную за неимением соответствия» нет.
- Между Турнирным сайтом и Рейтингом конвертируются главная и страницы игрока / турнира / команды; на TS при копировании/переключении сохраняются подпути и query; на рейтинги — канонический path без хвоста и посторонних параметров; между `.gg`, `.fun`, `chgk.quest`, `elo-chgk.uk` и `a2.pecheny.me|kz|ru` — через канонический тип страницы в `sites.js`.
- Для `chgk-ratings.vercel.app` два действия в `Sites.COMPARISON_TARGETS` с раздельной видимостью. Сводка и /vs принимают player или team. У пары в /vs доступно только копирование пары. Для этого хоста достаточно tabs, без content script и новых разрешений.
- Тема ТС выбирается одним `tsTheme`. Старые значения сохраняют прежний дизайн, `new-*` задаёт новый. В auto класс `facelift` и `data-own-theme` определяют новый дизайн и тему «Своя». Для копирования ссылок ТС на рейтингах палитра «Своей» хранится отдельно в `storage.local.tsSwitcherOwnCopy`. Записи идут через очередь Settings по изменению, приватные вкладки не меняют палитру. Обновлять `themes.css` и `themes-facelift.css` независимо, затем запускать генератор.
- Preferred A2: отдельный `preferredA2Host` в options (off / a2.pecheny.me|kz|ru); DNR / webRequest сохраняет любой путь внутри A2. Явный клик обходит перехват через общий ts_switcher_direct. TS login grace ограничен TS-доменами, включая восстановленные session rules.
- Preferred TS: DNR (Chromium) / webRequest (Firefox). `/login` и `/logout` на зеркалах не перехватываются preferred-правилами. Обход осознанного перехода из попапа: `?ts_switcher_direct=1` (DNR allow / webRequest skip), не tab-wide bypass.
- Увод сайта на `rating.chgk.info/login` переписывается: при preferred — на preferred; при preferred=off — на последний TS-хост вкладки (не info). Обход: `?ts_switcher_direct=1` (ссылки «Войти» в options).
- После `/login` preferred-redirection в этой вкладке выключен до запроса `/logout` или закрытия вкладки (login grace). Учитываются logout с HTTP redirect и info/login как конечный URL серверной цепочки.
- Fallback очищается по `webNavigation.onCompleted`, а не `tabs.onUpdated complete`: последнее приходит и для страницы ошибки браузера. Отменённые навигации не считаются недоступностью сайта.
- В options напротив TS-хостов (info / .me / .kz / .ru) есть ссылка «Войти» → `/login` в новой вкладке (с bypass-параметром).
- Fallback-баннер показывает только хосты с включённой видимостью переключения; подписи — короткие (`.me`), полный хост в `title`.
- Кнопки копирования занимают до трёх рядов. В каждом столько колонок, сколько видно кнопок (`--copy-cols`). По умолчанию до четырёх ТС, семи рейтингов и двух действий сравнения. Текущий хост тоже показывается (в отличие от switch).

## Verify

- Быстрые проверки: `python tools/generate-themes.py --check`, `node tests/audit-themes.cjs`, `node tests/audit-ui.cjs`, `node tests/audit-background.cjs`, `python tests/audit-build.py`.
- Настоящие браузеры и зависимости: `tests/README.md`. Ручная проверка: Chromium загрузить `src`; Firefox собрать `python build.py` и установить ZIP временно. Сценарии: 12 хостов, сравнение рейтингов, обе версии дизайна ТС и «Своя», отдельный preferred A2, preferred `.ru`, вход/выход, fallback, options.

## Secrets and privacy

- В отслеживаемых исходниках секретов нет; в рабочей папке могут быть игнорируемые PEM-ключи. Их содержимое не выводить и в Git не добавлять.
- Настройки хранятся локально; URL ошибки и последний TS-хост вкладки — в session storage, при его отсутствии в local. Текст страниц не сохраняется, телеметрии нет.
- Workflows содержат выпуск GitHub и публикацию в магазины с GitHub Secrets. Обычная проверка/сборка локальна; публикация — отдельное действие.
