# esp_littlefs (componente ESP-IDF incorporado)

Cópia de https://github.com/joltwallet/esp_littlefs na tag **v1.14.1**
(commit 41873c20fb5cdbcf28d7d6cc04e4bcb4a1305317), com o submódulo littlefs no commit
f53a0cc961a8acac85f868b431d2f3e58e447ba3. É a mesma versão usada pelo SDK pré-compilado do
Arduino-ESP32 2.0.17.

Usado apenas pelo ambiente `esp32c3-lowpower` (Arduino como componente do ESP-IDF): sem ele a
biblioteca LittleFS do Arduino é compilada vazia (depende de `CONFIG_LITTLEFS_PAGE_SIZE`).
Foram removidos testes, exemplos, benchmarks e scripts de CI; o código-fonte não foi alterado.
Licença MIT (LICENSE) e BSD-3-Clause (src/littlefs/LICENSE.md).
