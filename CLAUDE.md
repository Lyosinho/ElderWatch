# ElderWatch: guia para o Claude Code

Pulseira de detecção de quedas (Projeto Integrador V, Sistemas de Informação, UNIPAM). Este repositório
tem todo o software: firmware da pulseira, backend, painel web e um simulador de pulseira. Comece pelo
`README.md`; a documentação detalhada está em `docs/`, em português.

## Estado atual (leia antes de propor qualquer coisa)

O backend **já existe e está completo**: API, motor de alertas, escalonamento, tempo real, push, SMS,
OTA, relatórios e LGPD, em `apps/api`. O painel em `apps/web` também está pronto e segue as telas da
apresentação *pixel perfect*. Em 05/10/2026 passavam 597 testes de TypeScript, 52 no navegador,
9 de sistema e 66 nativos do firmware, e os três ambientes do firmware compilavam.

Não reescreva nada disso. Corrija ou estenda o que houver, rodando os testes antes e depois.

O que **falta** é a parte de bancada, com a pulseira de verdade. O firmware foi compilado e testado
só no computador:

- ligar a pulseira ao servidor;
- conferir a pinagem;
- calibrar sensores e bateria;
- rodar os testes de aceite do Projeto de Intervenção (`docs/TESTES.md`).

## Ligar a pulseira real ao sistema

1. **Pinagem.** Compare a montagem física com `docs/FIRMWARE.md` (seção "Pinagem e ligação") e com
   `firmware/include/config.h`. A pinagem foi definida no projeto e pode não bater com a pulseira
   montada. Se for diferente, mude só `config.h` e atualize a tabela do `docs/FIRMWARE.md`. Antes,
   leia a explicação de por que cada pino foi escolhido: alguns são de boot (*strapping*) e só
   GPIO0–5 acordam o chip.

2. **Servidor.** Requisitos: Node.js 22 e pnpm 8. Depois:

   ```bash
   pnpm install
   pnpm dev
   ```

   A API sobe em `0.0.0.0:3000` e o painel em http://localhost:5173. O banco embutido já nasce com
   dados de demonstração. As contas abaixo usam a senha `elderwatch`:

   | Conta | Papel |
   |---|---|
   | `equipe@elderwatch.app` | administrador |
   | `ana@elderwatch.app` | cuidadora |

   Libere a porta 3000 no firewall do Windows para a pulseira alcançar o PC.

3. **Gravar o firmware.** Instale o PlatformIO (`pip install platformio` ou a extensão do VS Code).
   Os caminhos `C:\Users\lyosi\.elderwatch-tools` citados nos docs só existem no PC do Alex.

   ```bash
   cd firmware
   pio run -e esp32c3 -t upload
   pio device monitor
   ```

   O ambiente `esp32c3` é o de bancada. O `esp32c3-lowpower` é a versão final de baixo consumo e
   complica a USB; veja "Energia" no `docs/FIRMWARE.md`.

4. **Cadastrar e provisionar.**
   - Entre no painel como administrador, abra Pulseiras → Cadastrar pulseira e copie o token, que é
     mostrado uma única vez.
   - No console serial, rode:

     ```
     wifi "<rede 2,4 GHz>" <senha>
     api http://<IP do PC na rede>:3000
     token <token>
     status
     ```

   Em rede local use `http://`, porque o firmware não aceita certificado autoassinado.

5. **Conferir.**
   - `i2c` deve mostrar 0x53 (ADXL345) e 0x57 (MAX30102).
   - `test vibrate` deve acionar o motor.
   - `test fall` abre a janela de 15 s. Sem cancelar, o alerta aparece no painel.

   Se algo falhar, veja "Solução de problemas" no `docs/FIRMWARE.md`.

Sem o hardware, o simulador fala o mesmo protocolo. Veja `docs/SIMULADOR.md` ou rode
`pnpm simulator -- --token <token> --name "<nome>"`.

## Onde está cada coisa

| Pasta ou arquivo | Conteúdo |
|---|---|
| `packages/shared` | contrato (esquemas Zod) do protocolo pulseira ↔ servidor e da API |
| `docs/PROTOCOLO.md` | descrição do protocolo |
| `apps/api` | Fastify 5, Drizzle, PostgreSQL ou PGlite; configuração em `apps/api/.env.example` |
| `apps/web` | React 19 PWA |
| `apps/android` | app Android (Kotlin): o painel num WebView e o alarme nativo; veja `docs/ANDROID.md` |
| `firmware/lib/ew_core` | lógica pura e testável: detector de quedas, alerta, fila, PPG |
| `firmware/src` | drivers, rede, OTA e console |
| `hardware/caixa` | caixa da pulseira em OpenSCAD; `pulseira.scad` é a fonte e `checar_encaixe.py` confere o encaixe |
| `hardware/renders` | renders e vídeos do Blender (os `.blend` ficam fora do repositório) |
| `tools/bancada` | firmware de teste em MicroPython, não o oficial; redes e senha da OTA em `segredos.py`, fora do Git |
| `docs/DECISOES.md` | decisões tomadas quando requisitos e slides divergiam |
| `docs/RASTREABILIDADE.md` | requisito → código → teste |

Para mudar o protocolo, altere o contrato em `packages/shared` e os dois lados, o firmware e
`apps/api`.

## Testes

```bash
pnpm test && pnpm typecheck && pnpm lint
pnpm e2e:system                      # API real + painel + pulseiras virtuais
cd firmware && pio test -e native    # precisa de g++ no PATH
```

## Convenções

- Textos de tela, documentação e mensagens em português do Brasil, simples e diretos.
- Dados de exemplo sempre fictícios (LGPD). Nunca grave senha, token ou chave real no repositório:
  `.env` e `firmware/include/secrets.h` são ignorados pelo Git.
- Ao mudar o comportamento do sistema, atualize o documento correspondente em `docs/`.
