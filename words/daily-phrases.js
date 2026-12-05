// Short phrases for the Word of the day: every other day it brings one of
// these instead of a single word (see PHRASES_FROM in app.js). Each row is
// ["English", "Transliteration", "Hebrew", "Spanish", "Portuguese", "French"], with
// niqqud on the Hebrew, about family and positive things. They're shown in a
// mixed order that goes through the whole list before repeating, and a phrase
// a lesson taught so far already has is skipped, so add or remove rows freely.
// Keep each English, Spanish, Portuguese and French different from the others' (the
// check asks which Hebrew is which), and avoid phrases that change with the
// speaker's gender.
HebrewClass.setDailyPhrases([
  {
    title: "Family",
    es: { title: "Familia" },
    pt: { title: "Família" },
    fr: { title: "Famille" },
    ru: { title: "Семья" },
    rows: [
      ["My family", "Ha-mishpacha sheli", "הַמִּשְׁפָּחָה שֶׁלִּי", "Mi familia", "Minha família", "Ma famille", "Моя семья"],
      ["The whole family", "Kol ha-mishpacha", "כָּל הַמִּשְׁפָּחָה", "Toda la familia", "A família toda", "Toute la famille", "Вся семья"],
      ["Family is everything", "Ha-mishpacha hi ha-kol", "הַמִּשְׁפָּחָה הִיא הַכֹּל", "La familia lo es todo", "A família é tudo", "La famille, c'est tout", "Семья — это всё"],
      ["A happy family", "Mishpacha me'usheret", "מִשְׁפָּחָה מְאֻשֶּׁרֶת", "Una familia feliz", "Uma família feliz", "Une famille heureuse", "Счастливая семья"],
      ["My parents", "Ha-horim sheli", "הַהוֹרִים שֶׁלִּי", "Mis padres", "Meus pais", "Mes parents", "Мои родители"],
      ["My big brother", "Ha-ach ha-gadol sheli", "הָאָח הַגָּדוֹל שֶׁלִּי", "Mi hermano mayor", "Meu irmão mais velho", "Mon grand frère", "Мой старший брат"],
      ["My little sister", "Ha-achot ha-ktana sheli", "הָאָחוֹת הַקְּטַנָּה שֶׁלִּי", "Mi hermana menor", "Minha irmã mais nova", "Ma petite sœur", "Моя младшая сестра"],
      ["Grandpa and Grandma", "Saba ve-savta", "סַבָּא וְסַבְתָּא", "El abuelo y la abuela", "Vovô e vovó", "Papi et mamie", "Дедушка и бабушка"],
      ["My home", "Ha-bayit sheli", "הַבַּיִת שֶׁלִּי", "Mi casa", "Minha casa", "Ma maison", "Мой дом"],
      ["Family dinner", "Aruchat erev mishpachtit", "אֲרוּחַת עֶרֶב מִשְׁפַּחְתִּית", "Cena familiar", "Jantar em família", "Dîner en famille", "Семейный ужин"],
      ["Good friends", "Chaverim tovim", "חֲבֵרִים טוֹבִים", "Buenos amigos", "Bons amigos", "De bons amis", "Хорошие друзья"],
      ["Good night", "Layla tov", "לַיְלָה טוֹב", "Buenas noches", "Boa noite", "Bonne nuit", "Спокойной ночи"],
      ["Sweet dreams", "Chalomot paz", "חֲלוֹמוֹת פָּז", "Dulces sueños", "Bons sonhos", "Fais de beaux rêves", "Сладких снов"],
      ["Happy birthday", "Yom huledet same'ach", "יוֹם הֻלֶּדֶת שָׂמֵחַ", "Feliz cumpleaños", "Feliz aniversário", "Joyeux anniversaire", "С днём рождения"],
      ["Welcome (to everyone)", "Bruchim ha-ba'im", "בְּרוּכִים הַבָּאִים", "Bienvenidos", "Sejam bem-vindos", "Bienvenue à tous", "Добро пожаловать (всем)"]
    ]
  },
  {
    title: "Positive phrases",
    es: { title: "Frases positivas" },
    pt: { title: "Frases positivas" },
    fr: { title: "Phrases positives" },
    ru: { title: "Добрые фразы" },
    rows: [
      ["Thank you very much", "Toda raba", "תּוֹדָה רַבָּה", "Muchas gracias", "Muito obrigado/a", "Merci beaucoup", "Большое спасибо"],
      ["Congratulations!", "Mazal tov!", "מַזָּל טוֹב!", "¡Felicidades!", "Parabéns!", "Félicitations !", "Поздравляю!"],
      ["Well done!", "Kol ha-kavod!", "כָּל הַכָּבוֹד!", "¡Bien hecho!", "Muito bem!", "Bravo !", "Молодец!"],
      ["Have a nice day", "Yom na'im", "יוֹם נָעִים", "Que tengas un buen día", "Tenha um bom dia", "Bonne journée", "Приятного дня"],
      ["Have a good week", "Shavua tov", "שָׁבוּעַ טוֹב", "Buena semana", "Boa semana", "Bonne semaine", "Хорошей недели"],
      ["Happy holiday", "Chag same'ach", "חַג שָׂמֵחַ", "Felices fiestas", "Boas festas", "Joyeuses fêtes", "С праздником"],
      ["Happy New Year", "Shana tova", "שָׁנָה טוֹבָה", "Feliz año nuevo", "Feliz Ano Novo", "Bonne année", "С Новым годом"],
      ["All the best", "Kol tuv", "כָּל טוּב", "Todo lo mejor", "Tudo de bom", "Tout le meilleur", "Всего хорошего"],
      ["Everything will be OK", "Yihye be-seder", "יִהְיֶה בְּסֵדֶר", "Todo va a estar bien", "Vai dar tudo certo", "Tout ira bien", "Всё будет хорошо"],
      ["Get well soon", "Refu'a shlema", "רְפוּאָה שְׁלֵמָה", "Que te mejores pronto", "Melhoras", "Bon rétablissement", "Скорейшего выздоровления"],
      ["See you soon", "Lehitra'ot be-karov", "לְהִתְרָאוֹת בְּקָרוֹב", "Nos vemos pronto", "Até logo", "À bientôt", "До скорой встречи"],
      ["Peace and love", "Shalom ve-ahava", "שָׁלוֹם וְאַהֲבָה", "Paz y amor", "Paz e amor", "Paix et amour", "Мир и любовь"],
      ["Lots of love", "Hamon ahava", "הָמוֹן אַהֲבָה", "Mucho amor", "Muito amor", "Plein d'amour", "Много любви"],
      ["A warm hug", "Chibuk cham", "חִבּוּק חַם", "Un abrazo cálido", "Um abraço apertado", "Un câlin bien chaud", "Тёплые объятия"],
      ["A big smile", "Chiyuch gadol", "חִיּוּךְ גָּדוֹל", "Una gran sonrisa", "Um grande sorriso", "Un grand sourire", "Широкая улыбка"]
    ]
  }
]);
