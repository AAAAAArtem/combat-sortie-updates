; Українська локалізація інсталятора для «Координаційний центр супроводу бою»
; Зрозумілі підказки для недосвідчених користувачів

!macro customHeader
  !ifndef MUI_ABORTWARNING
    !define MUI_ABORTWARNING
  !endif
  !ifndef MUI_ABORTWARNING_TEXT
    !define MUI_ABORTWARNING_TEXT "Ви дійсно бажаєте зупинити встановлення програми?$\r$\nЯкщо вийдете зараз, програму доведеться встановити заново."
  !endif

  !ifndef MUI_DIRECTORYPAGE_TEXT_TOP
    !define MUI_DIRECTORYPAGE_TEXT_TOP "Програма встановиться у папку, вказану нижче.$\r$\n$\r$\nЯкщо ви не знаєте, що обрати — нічого не змінюйте та просто натисніть «Встановити»."
  !endif
  !ifndef MUI_DIRECTORYPAGE_TEXT_DESTINATION
    !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "Папка на комп’ютері, куди буде встановлено програму:"
  !endif

  !ifndef MUI_FINISHPAGE_TITLE
    !define MUI_FINISHPAGE_TITLE "Готово! Програму успішно встановлено"
  !endif
  !ifndef MUI_FINISHPAGE_TEXT
    !define MUI_FINISHPAGE_TEXT "«Координаційний центр супроводу бою» встановлено на ваш комп’ютер.$\r$\n$\r$\nВи можете відкривати її через ярлик на Робочому столі або через меню «Пуск». Усі оновлення програма перевірятиме автоматично.$\r$\n$\r$\nНатисніть «Готово», щоб закрити це вікно."
  !endif
  !ifndef MUI_FINISHPAGE_RUN_TEXT
    !define MUI_FINISHPAGE_RUN_TEXT "Відкрити програму одразу після натискання «Готово»"
  !endif
!macroend

!macro customInit
  ; Примусово встановлюємо українську мову інтерфейсу (LCID 1058),
  ; навіть якщо сама система Windows налаштована іншою мовою
  StrCpy $LANGUAGE 1058
!macroend

!macro customWelcomePage
  !ifdef MUI_WELCOMEPAGE_TITLE
    !undef MUI_WELCOMEPAGE_TITLE
  !endif
  !define MUI_WELCOMEPAGE_TITLE "Вітаємо у встановленні програми$\r$\n«Координаційний центр супроводу бою»"

  !ifdef MUI_WELCOMEPAGE_TEXT
    !undef MUI_WELCOMEPAGE_TEXT
  !endif
  !define MUI_WELCOMEPAGE_TEXT "Цей помічник за кілька кроків встановить програму на ваш комп’ютер та створить ярлик на Робочому столі.$\r$\n$\r$\nНічого складного налаштовувати не потрібно — достатньо натискати «Далі».$\r$\n$\r$\nЯкщо попередня версія програми зараз відкрита, будь ласка, закрийте її перед початком.$\r$\n$\r$\nНатисніть «Далі», щоб продовжити."

  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customUnWelcomePage
  !ifdef MUI_WELCOMEPAGE_TITLE
    !undef MUI_WELCOMEPAGE_TITLE
  !endif
  !define MUI_WELCOMEPAGE_TITLE "Видалення програми$\r$\n«Координаційний центр супроводу бою»"

  !ifdef MUI_WELCOMEPAGE_TEXT
    !undef MUI_WELCOMEPAGE_TEXT
  !endif
  !define MUI_WELCOMEPAGE_TEXT "Цей помічник видалить програму з вашого комп’ютера.$\r$\n$\r$\nУсі ваші місії та записи в спільній хмарній базі залишаться збереженими — вони не видаляються.$\r$\n$\r$\nНатисніть «Далі», щоб продовжити, або «Скасувати», якщо передумали."

  !insertmacro MUI_UNPAGE_WELCOME
!macroend
