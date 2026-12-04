# Источники данных

## Учебные объявления

Фотографии собак взяты из набора Zhimin He, [Multi-pose dog dataset](https://doi.org/10.17632/v5j6m8dzhv.1), 2023. Набор опубликован по [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Для веб-демо фотографии перекодированы в JPEG и ограничены размером 500 пикселей по длинной стороне. Данные об объявлениях, включая имена и места съёмки, вымышлены.

| Файлы JanDos | Фото объявления | Фото для проверки |
| --- | --- | --- |
| `dog-1.jpg`, `dog-1-query.jpg` | `0_c1s1_7.jpg` | `0_c4s6_4.jpg` |
| `dog-2.jpg`, `dog-2-query.jpg` | `10_c1s2_1.jpg` | `10_c4s5_3.jpg` |
| `dog-3.jpg`, `dog-3-query.jpg` | `119_c5s5_7.jpg` | `119_c4s1_5.jpg` |
| `dog-4.jpg`, `dog-4-query.jpg` | `158_c1s3_7.jpg` | `158_c3s3_20.jpg` |
| `dog-5.jpg`, `dog-5-query.jpg` | `137_c1s6_2.jpg` | `137_c3s6_8.jpg` |
| `dog-6.jpg`, `dog-6-query.jpg` | `147_c3s2_3.jpg` | `147_c6s5_14.jpg` |

`demo-vectors.json` содержит признаки этих фотографий, рассчитанные моделью [Xenova/dinov2-small](https://huggingface.co/Xenova/dinov2-small) через Transformers.js 3.8.1. Для демонстрации сравниваются нормализованные векторы CLS из 384 значений.

## Ветеринарные точки

Адрес и координаты каждой точки сверены с её открытой карточкой, ссылка указана в `vets.json`. Клиника «Айболит» также есть в [реестре ветеринарных организаций](https://tanba.kezekte.kz/ru/frameless/vetclinic/list?p=43).
