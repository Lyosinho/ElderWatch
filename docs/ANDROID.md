# App Android

O app é o painel do ElderWatch dentro de um WebView, com um alarme nativo por cima. Quedas e SOS
tocam como despertador, no volume de alarme (mesmo com o celular no silencioso ou no vibrar), em
tela cheia por cima da tela de bloqueio, até alguém responder. Decisão em
[`DECISOES.md`](./DECISOES.md), D23.

## Como funciona

* **Login:** é o mesmo do painel. O app usa o cookie de sessão do WebView.
* **Tempo real:** depois do login, um serviço em primeiro plano fica conectado a `GET /api/stream`,
  o mesmo tempo real do painel. A cada evento `alert`, ele lê `GET /api/alerts/:id`.
* **Alarme:** toca enquanto o alerta está aberto e sem "Estou a caminho". Ao tocar, o app avisa a
  entrega (`POST /api/alerts/:id/displayed`).
* **Tela do alarme:** laranja, com o logo dentro de dois anéis de sinal, o nome em negrito e os
  botões arredondados (18 dp, sem sombra), iguais aos da tela de socorro do painel.
* **Botões do alarme:**
  * "Estou a caminho" chama `POST /api/alerts/:id/on-the-way`.
  * "Ver no painel" abre o alerta.
  * "Silenciar" para o som, mas mantém o aviso (sem tela cheia). O app cancela a notificação e
    publica de novo em silêncio, porque atualizar em silêncio não interrompe o som insistente.
* **Reconexão:** ao voltar a conexão, o app confere `GET /api/alerts/active`, para não perder
  alerta aberto enquanto estava sem rede.
* **Sem internet ao abrir** (ex.: logo depois de ligar o celular): no lugar da página de erro do
  Chrome aparece "Sem internet" com "Tentar de novo", e o painel abre sozinho quando a rede volta.
* **Depois de reiniciar ou atualizar o app,** o serviço volta sozinho (`BootReceiver`), sem abrir
  o app.
* **Android 15** desenha o app atrás das barras do sistema: o fundo claro atrás da barra de status
  (com ícones escuros) e a moldura da tela do alarme mantêm a margem e os ícones legíveis.
* **Ajustes:** dentro do app, Ajustes → Notificações mostra "Pelo app", porque o Web Push não
  existe no WebView.
* **Trocar o Wi-Fi de uma pulseira por perto** (Pulseiras → "Trocar o Wi-Fi de uma pulseira"; o
  painel só mostra o botão dentro do app, pela ponte `window.ElderWatchAndroid.trocarWifi()`):
  1. Dois toques no botão da pulseira abrem por 5 min a rede dela, com o nome do serial (`EW-0004`).
     O app procura as redes `EW-` por perto e só mostra as vistas nos últimos 30 s. No Android 13+ pede "Dispositivos Wi-Fi por perto";
     até o 12, a busca de redes exige a localização ligada.
  2. Ao tocar numa pulseira, o Android pergunta se pode conectar nela (rede sem internet, senha
     fixa `elderwatch`). Se o celular já estiver na rede da pulseira, o app usa essa conexão. Se o
     Android recusar a conexão temporária (acontece em Xiaomi com Android 11), o app pede para entrar
     na rede `EW-…` pelos ajustes de Wi-Fi e segue sozinho quando o celular volta para a tela. O app usa a biblioteca oficial da Espressif
     (`esp-idf-provisioning-android`, segurança 1 com o serial como prova de posse): a conversa vai
     cifrada. Ela usa HTTP simples até 192.168.4.1, liberado só para esse endereço em
     `res/xml/network_security_config.xml`; sem isso o Android bloqueia a conexão e a troca falha
     mesmo com o celular na rede da pulseira.
  3. A pulseira mostra as redes que enxerga (só 2,4 GHz) e testa a escolhida antes de salvar.
     Senha errada ou rede fora do alcance voltam para a lista, na mesma janela.
  4. A tela roda num processo próprio (`:trocawifi`), porque a biblioteca prende o processo à rede
     da pulseira, que não tem internet. O painel e o alarme seguem na rede normal, e o processo
     termina ao fechar a tela.

O backend não muda. O código fica em `apps/android/app/src/main/java/app/elderwatch/android`:

| Arquivo | Função |
|---|---|
| `MainActivity.kt` | painel no WebView, permissões, liga e desliga o serviço conforme o login |
| `AlertService.kt` | conexão com o tempo real, alarme, "Estou a caminho" |
| `AlarmActivity.kt` | tela cheia do alarme |
| `Notifications.kt` | canais: alarme (som de alarme, insistente) e aviso fixo de conexão |
| `SseParser.kt`, `Alerts.kt` | leitura do tempo real e dos alertas (com testes em `app/src/test`) |
| `TrocarWifiActivity.kt` | troca do Wi-Fi de uma pulseira por perto (processo `:trocawifi`) |

## Gerar o APK

Requisitos: JDK 17 ou mais novo e Android SDK com a plataforma 35. O Gradle vem pelo `gradlew`.

```bash
cd apps/android
./gradlew assembleDebug            # app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest        # testes da lógica pura
./gradlew lintDebug                # lint do Android
```

O servidor padrão é `https://elderwatch.codag.site`. Para outro servidor, use
`./gradlew assembleDebug -PelderwatchUrl=https://outro-servidor`. Precisa ser HTTPS, porque o
Android bloqueia HTTP comum.

## Instalar e preparar o celular

1. Copie o `app-debug.apk` para o celular e abra o arquivo. Libere "instalar apps desconhecidos"
   quando o Android pedir. Com cabo, use `adb install -r app-debug.apk`.
2. Entre com a conta do painel.
3. Aceite as notificações.
4. No Android 14 ou mais novo, libere o **alarme em tela cheia**.
5. Tire o app da **economia de bateria**. Sem isso, o Android pode cortar a conexão com a tela
   apagada. Em Samsung e Xiaomi, deixe a bateria do app "sem restrições".
   Na Xiaomi, ligue também o **início automático** do app: sem ele, o MIUI não deixa o serviço
   voltar depois de o app sair das recentes, de uma atualização ou de reiniciar o celular. Para
   nunca ser fechado, tranque o app nas recentes (segure o card e toque no cadeado).
6. Se usar o "Não perturbe", deixe os alarmes liberados.

A barra de notificações mostra "Acompanhando os alertas" enquanto o app está conectado. Se o
sistema fechar o app (ao sair das recentes, por exemplo), o serviço volta sozinho em alguns
segundos, e um vigia confere a cada 15 min.

## Limitações

* O app depende de internet e mantém uma conexão aberta, o que gasta um pouco de bateria.
* Sem Firebase (FCM), um Android em economia agressiva de bateria pode atrasar o aviso. A liberação
  da bateria do passo 5 resolve na maioria dos aparelhos.
* É um APK de depuração, instalado à mão, fora da Play Store.
