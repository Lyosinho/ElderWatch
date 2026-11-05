# Componente com o código do firmware (ambiente esp32c3-lowpower). O PlatformIO compila os
# fontes; este arquivo só os declara para o sistema de build do ESP-IDF.
file(GLOB_RECURSE app_sources ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp ${CMAKE_CURRENT_SOURCE_DIR}/*.c)
idf_component_register(SRCS ${app_sources} EMBED_FILES ../certs/x509_crt_bundle.bin)
