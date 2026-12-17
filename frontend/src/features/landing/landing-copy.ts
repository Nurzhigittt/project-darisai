export interface LandingCopy {
  nav: {
    how: string;
    students: string;
    teachers: string;
    questions: string;
    login: string;
    menu: string;
    close: string;
  };
  hero: {
    title: string;
    accent: string;
    body: string;
    teacherCta: string;
    studentCta: string;
    note: string;
    chips: string[];
  };
  join: {
    title: string;
    label: string;
    placeholder: string;
    button: string;
    hint: string;
    helper: string;
    teacherPrompt: string;
  };
  demo: {
    label: string;
    course: string;
    topic: string;
    student: string;
    teacher: string;
    timer: string;
    after: string;
    caption: string;
  };
  statement: { title: string; body: string };
  roles: {
    studentTitle: string;
    studentBody: string;
    studentPoints: string[];
    teacherTitle: string;
    teacherBody: string;
    teacherPoints: string[];
  };
  process: {
    title: string;
    steps: { title: string; body: string }[];
  };
  faq: {
    title: string;
    /** Real numbers from the product's own settings, shown beside the questions. */
    facts: { value: string; label: string }[];
    items: { question: string; answer: string }[];
  };
  closing: { title: string; body: string; studentCta: string };
}

export const landingCopy: Record<"en" | "ru" | "kk", LandingCopy> = {
  en: {
    nav: {
      how: "How it works",
      students: "For students",
      teachers: "For lecturers",
      questions: "Questions",
      login: "Lecturer login",
      menu: "Open menu",
      close: "Close menu"
    },
    hero: {
      title: "Didn’t get it?",
      accent: "That’s okay.",
      body: "Join your lecture and tap “I don’t understand” when you need an explanation. Your lecturer sees the audience’s combined signal.",
      teacherCta: "Lecturer login",
      studentCta: "Enter a code",
      note: "Your lecturer will share the code.",
      chips: [
        "No account",
        "In your browser",
        "One tap"
      ]
    },
    join: {
      title: "In a lecture?",
      label: "Code from your lecturer",
      placeholder: "6 characters",
      button: "Join the lecture",
      hint: "6 characters: letters and numbers.",
      helper: "No code yet? Ask your lecturer.",
      teacherPrompt: "Teaching a class?"
    },
    demo: {
      label: "Try it here",
      course: "Introduction to statistics",
      topic: "Correlation and causation",
      student: "Your screen",
      teacher: "Lecturer’s screen",
      timer: "During the lecture",
      after: "An explanation may help",
      caption: "You can try the button. This is an example, not a live lecture. In a real lecture the room signal is built from many students' taps together, and it never shows who tapped."
    },
    statement: {
      title: "Asking can be harder than it looks",
      body: "A new topic, a quick explanation, an unfamiliar example. It happens. One tap lets you say you need a little more explanation."
    },
    roles: {
      studentTitle: "Lost the thread? Say so.",
      studentBody: "You don’t need a perfectly worded question. Tap “I don’t understand” and keep listening.",
      studentPoints: [
        "Join with a code or QR",
        "No name, email or account needed",
        "Send a signal without interrupting"
      ],
      teacherTitle: "Know when to explain a little more",
      teacherBody: "The audience’s combined signal helps you notice when an explanation may help. You decide whether to pause, give an example or go over an idea again.",
      teacherPoints: [
        "Share a lecture code or QR",
        "See feedback from the audience as a whole",
        "Review signal activity after class"
      ]
    },
    process: {
      title: "Get the code. Join. Tap when you need to.",
      steps: [
        {
          title: "Enter the code",
          body: "Get the six-character code from your lecturer, or scan the QR on their screen."
        },
        {
          title: "Tap if you get stuck",
          body: "Your lecture has a button: “I don’t understand”. Use it when you need an explanation."
        },
        {
          title: "Your lecturer sees the bigger picture",
          body: "The lecturer sees the audience’s combined signal and chooses when to explain more."
        }
      ]
    },
    faq: {
      title: "Good to know",
      facts: [
        { value: "6", label: "characters in a lecture code. No account, nothing to install." },
        { value: "15 s", label: "between two signals from one phone, so one person can’t fill the room." },
        { value: "3", label: "students have to take part before the lecturer sees a room signal." },
        { value: "0", label: "names or emails travel with a signal." }
      ],
      items: [
        {
          question: "Do I need an account?",
          answer: "No. Enter the lecture code or scan your lecturer’s QR. It works in your browser, so there’s nothing to install."
        },
        {
          question: "Can the lecturer see that I pressed the button?",
          answer: "Their screen shows combined audience activity, not your individual signals. You don’t need to enter your name or email. The privacy page explains how data is handled."
        },
        {
          question: "Do fewer signals mean everyone understands?",
          answer: "No. People can stay quiet for lots of reasons. DärisAI shows signal activity; it doesn’t treat silence as proof of understanding."
        },
        {
          question: "How can a lecturer start using it?",
          answer: "Sign in with a lecturer invite code, create a course and a lecture, then share the lecture code with students."
        }
      ]
    },
    closing: {
      title: "Got your lecture code?",
      body: "Enter it and join your class.",
      studentCta: "Enter a code"
    }
  },
  ru: {
    nav: {
      how: "Как это работает",
      students: "Студентам",
      teachers: "Преподавателям",
      questions: "Вопросы",
      login: "Вход для преподавателя",
      menu: "Открыть меню",
      close: "Закрыть меню"
    },
    hero: {
      title: "Не всё понятно?",
      accent: "Это нормально.",
      body: "Подключитесь к лекции и нажмите «Я не понимаю», когда нужно пояснение. Преподаватель увидит общий сигнал аудитории.",
      teacherCta: "Вход для преподавателя",
      studentCta: "Ввести код",
      note: "Код лекции подскажет преподаватель.",
      chips: [
        "Без аккаунта",
        "В браузере",
        "Одно касание"
      ]
    },
    join: {
      title: "Вы на лекции?",
      label: "Код от преподавателя",
      placeholder: "6 символов",
      button: "Присоединиться",
      hint: "6 символов: буквы и цифры.",
      helper: "Нет кода? Попросите его у преподавателя.",
      teacherPrompt: "Ведёте занятие?"
    },
    demo: {
      label: "Попробуйте прямо здесь",
      course: "Введение в статистику",
      topic: "Корреляция и причинность",
      student: "Ваш экран",
      teacher: "Экран преподавателя",
      timer: "Во время лекции",
      after: "Пояснение может помочь",
      caption: "Кнопку можно нажать. Это пример, а не настоящая лекция. В настоящей лекции сигнал аудитории складывается из нажатий многих студентов и никогда не показывает, кто нажал."
    },
    statement: {
      title: "Спросить бывает сложнее, чем кажется",
      body: "Новая тема, быстрый темп, сложный пример — потерять нить может каждый. Одно касание поможет сказать, что вам нужно пояснение."
    },
    roles: {
      studentTitle: "Потеряли нить? Дайте знать.",
      studentBody: "Необязательно сразу формулировать вопрос. Нажмите «Я не понимаю» и продолжайте слушать.",
      studentPoints: [
        "Подключитесь по коду или QR",
        "Без имени, email и аккаунта",
        "Подайте сигнал, не прерывая лекцию"
      ],
      teacherTitle: "Замечайте, когда нужно пояснение",
      teacherBody: "Общий сигнал аудитории помогает заметить, когда стоит остановиться. Привести пример или разобрать мысль ещё раз — решаете вы.",
      teacherPoints: [
        "Поделитесь кодом или QR лекции",
        "Получайте общую обратную связь от аудитории",
        "Посмотрите сводку сигналов после занятия"
      ]
    },
    process: {
      title: "Код. Лекция. Одна кнопка.",
      steps: [
        {
          title: "Введите код",
          body: "Попросите у преподавателя код из шести символов или отсканируйте QR на экране."
        },
        {
          title: "Нажмите, если запутались",
          body: "На экране лекции есть кнопка «Я не понимаю». Нажмите её, когда нужно пояснение."
        },
        {
          title: "Преподаватель увидит общую картину",
          body: "Сигналы студентов складываются в общий сигнал аудитории. Преподаватель решает, когда пояснить подробнее."
        }
      ]
    },
    faq: {
      title: "Что ещё нужно знать",
      facts: [
        { value: "6", label: "символов в коде лекции. Без аккаунта и установки." },
        { value: "15 с", label: "между двумя сигналами с одного телефона: один человек не заполнит весь экран." },
        { value: "3", label: "студента должны участвовать, прежде чем преподаватель увидит сигнал аудитории." },
        { value: "0", label: "имён и адресов почты уходит вместе с сигналом." }
      ],
      items: [
        {
          question: "Мне нужен аккаунт?",
          answer: "Нет. Введите код лекции или отсканируйте QR от преподавателя. Всё работает в браузере, устанавливать приложение не нужно."
        },
        {
          question: "Преподаватель увидит, кто нажал кнопку?",
          answer: "На его экране видна общая активность аудитории, а не ваши отдельные сигналы. Вводить имя или email не нужно. Подробнее об обработке данных — в разделе «Конфиденциальность»."
        },
        {
          question: "Мало сигналов — значит, всем всё понятно?",
          answer: "Нет. Молчать можно по разным причинам. DärisAI показывает активность сигналов и не считает тишину доказательством понимания."
        },
        {
          question: "Как начать работу преподавателю?",
          answer: "Войдите по коду приглашения преподавателя, создайте курс и лекцию, затем поделитесь кодом лекции со студентами."
        }
      ]
    },
    closing: {
      title: "Код лекции уже есть?",
      body: "Введите его и присоединяйтесь к занятию.",
      studentCta: "Ввести код"
    }
  },
  kk: {
    nav: {
      how: "Қалай жұмыс істейді",
      students: "Студенттерге",
      teachers: "Оқытушыларға",
      questions: "Сұрақтар",
      login: "Оқытушы кабинеті",
      menu: "Мәзірді ашу",
      close: "Мәзірді жабу"
    },
    hero: {
      title: "Түсінбедіңіз бе?",
      accent: "Ондай болады.",
      body: "Дәріске қосылып, түсіндіру қажет болса, «Түсінбедім» батырмасын басыңыз. Оқытушы аудиторияның ортақ белгісін көреді.",
      teacherCta: "Оқытушы кабинеті",
      studentCta: "Кодты енгізу",
      note: "Дәріс кодын оқытушы береді.",
      chips: [
        "Аккаунтсыз",
        "Браузерде",
        "Бір рет басу"
      ]
    },
    join: {
      title: "Дәрістесіз бе?",
      label: "Оқытушы берген код",
      placeholder: "6 таңба",
      button: "Қосылу",
      hint: "6 таңба: әріптер мен сандар.",
      helper: "Код жоқ па? Оқытушыдан сұраңыз.",
      teacherPrompt: "Сабақ жүргізесіз бе?"
    },
    demo: {
      label: "Осында байқап көріңіз",
      course: "Статистикаға кіріспе",
      topic: "Корреляция және себеп-салдар байланысы",
      student: "Сіздің экраныңыз",
      teacher: "Оқытушы экраны",
      timer: "Дәріс кезінде",
      after: "Түсіндіру көмектесуі мүмкін",
      caption: "Батырманы басып көруге болады. Бұл — мысал, нақты дәріс емес. Нақты дәрісте аудитория белгісі көп студенттің басуларынан құралады және кім басқанын ешқашан көрсетпейді."
    },
    statement: {
      title: "Сұрақ қою әрдайым оңай емес",
      body: "Жаңа тақырып, жылдам түсіндіру, күрделі мысал — кез келген адам түсінбей қалуы мүмкін. Бір рет басып, қосымша түсіндіру қажет екенін білдіре аласыз."
    },
    roles: {
      studentTitle: "Түсінбей қалдыңыз ба? Белгі беріңіз.",
      studentBody: "Сұрақты бірден құрастыру міндетті емес. «Түсінбедім» батырмасын басып, тыңдай беріңіз.",
      studentPoints: [
        "Код немесе QR арқылы қосылыңыз",
        "Аты-жөн, email және аккаунт қажет емес",
        "Дәрісті бөлмей белгі беріңіз"
      ],
      teacherTitle: "Түсіндіру қажет сәтті байқаңыз",
      teacherBody: "Аудиторияның ортақ белгісі қашан кідіру керегін байқауға көмектеседі. Мысал келтіруді немесе ойды қайта түсіндіруді өзіңіз шешесіз.",
      teacherPoints: [
        "Дәріс кодын немесе QR көрсетіңіз",
        "Аудиторияның жалпы кері байланысын көріңіз",
        "Сабақтан кейін белгілердің қорытындысын қараңыз"
      ]
    },
    process: {
      title: "Код. Дәріс. Бір батырма.",
      steps: [
        {
          title: "Кодты енгізіңіз",
          body: "Оқытушыдан алты таңбалы кодты сұраңыз немесе экрандағы QR кодын сканерлеңіз."
        },
        {
          title: "Түсінбесеңіз, батырманы басыңыз",
          body: "Дәріс экранында «Түсінбедім» батырмасы бар. Түсіндіру қажет болғанда, соны басыңыз."
        },
        {
          title: "Оқытушы жалпы жағдайды көреді",
          body: "Студенттердің белгілері аудиторияның ортақ белгісін құрайды. Қашан толығырақ түсіндіруді оқытушы шешеді."
        }
      ]
    },
    faq: {
      title: "Сізде осындай сұрақтар болуы мүмкін",
      facts: [
        { value: "6", label: "таңбадан тұрады дәріс коды. Аккаунт пен қолданба керек емес." },
        { value: "15 с", label: "бір телефоннан жіберілетін екі белгінің арасы: бір адам бүкіл экранды толтыра алмайды." },
        { value: "3", label: "студент қатысқанда ғана оқытушы аудитория белгісін көреді." },
        { value: "0", label: "аты-жөн не email белгімен бірге жіберіледі." }
      ],
      items: [
        {
          question: "Маған аккаунт керек пе?",
          answer: "Жоқ. Дәріс кодын енгізіңіз немесе оқытушы көрсеткен QR кодын сканерлеңіз. Бәрі браузерде жұмыс істейді, қолданба орнатудың қажеті жоқ."
        },
        {
          question: "Оқытушы батырманы мен басқанымды көре ме?",
          answer: "Оның экранында сіздің жеке белгілеріңіз емес, аудиторияның жалпы белсенділігі көрінеді. Аты-жөніңізді немесе email енгізудің қажеті жоқ. Деректерді өңдеу туралы «Құпиялық» бөлімінен оқи аласыз."
        },
        {
          question: "Белгілер аз болса, бәрі түсінді деген сөз бе?",
          answer: "Жоқ. Үнсіздіктің түрлі себебі болуы мүмкін. DärisAI жіберілген белгілерді көрсетеді, бірақ үнсіздікті түсінгеннің дәлелі деп санамайды."
        },
        {
          question: "Оқытушы жұмысты қалай бастайды?",
          answer: "Оқытушының шақыру кодымен кіріп, курс пен дәріс құрыңыз. Содан кейін дәріс кодын студенттерге беріңіз."
        }
      ]
    },
    closing: {
      title: "Дәріс коды бар ма?",
      body: "Оны енгізіп, сабаққа қосылыңыз.",
      studentCta: "Кодты енгізу"
    }
  }
};
