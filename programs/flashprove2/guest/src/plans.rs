// Made by plans.sh from verifier/programs.sums. Every digest is that of a file `plan`.

/// A toy of Anthropic's. A proof under it proves nothing, so its verdict is always 4.
pub const TOY: &str = "61598a72a6b229eff0b5fc5332385fcee0fac8e9a4962eebda24eeb8cdd0501a";

pub const PLANS: [&str; 61] = [
    "0e65772edc5d246ccf2e7b3e703a94714aae757278345bc0fb32ac1519b8d4b0", // fastest
    "781f8ce21fc32dec738b42f96cd1f1ec909d1a0ae0bdd75df1e069b474fb00db", // fastest-packed
    "fd6bf6a1e2aa23f38dfba104edae28f6aa5da5321ad7023e1fa6e4612e6293ef", // fastest-classifier
    "8823643add18949a89593010dca61fcd4b2252023c65e0dceb360eb6e6ebccc7", // fastest-quiet
    "634b471e0a4d2c9f3c2214c23e65adad40ab7734d2bbb9cb1b21cf609d3c3eab", // fastest-8K to1K
    "34467e797787c064c4d8ffd8617a10d7438c7bea631bf594b8d0b5c17380c662", // fastest-8K to2K
    "3f8708e61e4ed3a5ac2660d235e769b1e3d196621421c83cbaab863b2b11fa7e", // fastest-8K to4K
    "0309ef016284cb971c2aa15ee9834586fb3354d273a7979cda63247a9726fb23", // fastest-8K to8K
    "953fa922e3618339659aad5ae562066452f171f828b9bdc400797cd85d9bb378", // fastest-8K-classifier to1K
    "e6091a68c53818b5c55351ce9fa699ecdc13293f8e828aa44e5b1d0131853a5e", // fastest-8K-classifier to2K
    "b9ad79c8cafbe743fc71f72d640e980bb5a0e9fbb9d5b941a8628f7b4f010e2c", // fastest-8K-classifier to4K
    "e716608b6c2a467252b2f50dc5d77108fbab6e95d4958242cac63a56efd465ea", // fastest-8K-classifier to8K
    "e96875e56d7f90895ca0b3a91d541a556a46f72f1e2684658a4a866605d914ce", // fastest-8K-packed to1K
    "49fb8cdc5c72c2cb33301391749259a6ded7f6bfb2c8e2fb32d910129a95bcf2", // fastest-8K-packed to2K
    "b282d21cbd0f13b05a3028f10e4a7b78ae890472361eba4ce1afe9e2d837401f", // fastest-8K-packed to4K
    "283e356a9e2508201af55929475f6938f37d40647fd0726950f948752230eff5", // fastest-8K-packed to8K
    "ee7f459c90ce89f9e5c8a50679c9bd6f32d1686c5fa507192c14aa41c750508f", // fastest-256K to16K
    "131eb3b8918f189b1ec8cbeaba2dc73d2abdf64d8a0e0376a82ea3e0725a25ae", // fastest-256K to32K
    "e1a2c2e396773883b8fdd224fee5625c1b58b228ce9cf258bdc9c9996a4878fb", // fastest-256K to64K
    "2f34a5dcd5ba876662b998a1bf30ed9641e1ae6e07e5b55c30f3c21e3c9dde9d", // fastest-256K to128K
    "cc0b97dbc82f7804e380f4d8cc9e1209b9a2eab8338619b92f4b6cebe40735f3", // fastest-256K to256K
    "c92b044fc96eb8ea6441a70768b1d7b9d9aa7c04fb34d517874dab56fd8d23d1", // bf16
    "252c376034bc7c14a99fc7b25fc5fedeee124ecc5c97650e87d3bee7e5d29af3", // bf16-packed
    "df11e53802d02febeab5440ffa961964afe4e79846395ecff3873f520d868c78", // bf16-classifier
    "9de819f5a87fd882383393292e00ef38024467f5e1fc2f31a202c07952d7ab1c", // bf16-4K-classifier to1K
    "60f8751af33feebae55f583ea839a3a72781fd20e4bc8b94050aba4b4923f62c", // bf16-4K-classifier to2K
    "d0dbf4003c728a527400414299d68b9d174e865add06359621b52cec6d259751", // bf16-4K-classifier to4K
    "88aa844b22e062b3be31f0b8c2cd054c12077b8071998ee676096280ce83fdbf", // bf16-8K to1K
    "b8f8ee58b163ac62c5cfacca064291b6b48b07be63f37e41c44bd7c6e5f86d7e", // bf16-8K to2K
    "96d04faf0ec86b17e07277cddfe01aa1bcecb8f9724c412e9602eb4bdf1c01dc", // bf16-8K to4K
    "b7f851b877da5d81bf15dac8e5e11739157039aa4738cd0959e3635a643effaa", // bf16-8K to8K
    "da6b6db498f29c8160c8ddae664e9d42620d9656e2bc06cdc57dea9d76e47f00", // bf16-8K-packed to1K
    "685b1c063b82f4af28fcc4dd02614a0759baa1fa5445d0581f34ae67e1946e20", // bf16-8K-packed to2K
    "5ca2b906994747e794731318ced1e02dd951725354adadc628005cf32e079e5a", // bf16-8K-packed to4K
    "2a9c916eedddbcd1a3cd865206d7907d1df4d89f5850e848b83e119b9d0d7596", // bf16-8K-packed to8K
    "60a98d2898177b768ba226ac446e5248022f9623c9b94f7d00c31a3eb80f6606", // bf16-alone
    "9358ad8a614d258438712237021d1816ab3e62aaff47b81903c4c4d32e417ea2", // bf16-8K-alone to1K
    "164a74d3ff60151aade61492f7ca6dc3f7f32e62ce969a3b902f3bd04c22e582", // bf16-8K-alone to2K
    "c364a2cd5ada896b1a79e546c5a3ed0e4403bc64cac3af6ce8cd2b76179a28ba", // bf16-8K-alone to4K
    "7f806f00110c8834affd71d83fe4b69e42c2d7ffb56e5e275b1ba5057d5a8a74", // bf16-8K-alone to8K
    "12f2898b352a8a918c9dfeef54cfc02d01fb04333fb667ffea8a8d5287f7f530", // bf16-16K-128K bf16-16K
    "d87e3e07d1d78a8a9a3aec392e313863fc4cc1aa56d2386b210568cf38d63f8c", // bf16-16K-128K bf16-16K-total
    "8c4a987304b3c99da47d34ce7cd968c2cf8bf41685a4e6b7024b68baf96855e6", // bf16-16K-128K bf16-32K
    "656b2e0d94bd7eb7463605aabaf5e42bcba020f7ecfe466b9cbf6decba87708a", // bf16-16K-128K bf16-32K-total
    "f491cbf6e2e4fd239f47ca404eda7de669c4fa82a5946a36991d2468befc35b5", // bf16-16K-128K bf16-64K
    "c022139b03aaa54538dac42b1bb95bfe57da0e0cae121b5e6dc1e63f29777274", // bf16-16K-128K bf16-64K-total
    "4cc94e52e0fe768ea6836f21812ab22affc5b211c74f5d77d6f3600cf11e6fab", // bf16-16K-128K bf16-128K
    "0bcfff99e3f29386dc52d97d94bb67fd67441bbcb593d9e3828b7c05b76ca810", // bf16-16K-128K bf16-128K-total
    "2eaf3d9355eaef9125ad4dbeec9fb34a48e791d5be7ac5e08c9d841ad4b67890", // hidden
    "f258805a4f6e8ff0e28704fd1ddcbd3bbe4c5646364f1843103c415dfad63804", // hidden-128K to16K
    "50203431edeefd2a286298fa6f43f926263fff57605da09ba7f0edfadd51c7f8", // hidden-128K to32K
    "415100ae46243910586bf0973d38d62d910a0461d3e8403804385e71fc6a4270", // hidden-128K to64K
    "0de3732f554f3fdb9b2803bbf93e18548e342a1838fe2f9e77a12aecf8651899", // hidden-128K to128K
    "b26b4c2c1e49366b7e2d61b267069e0f7ab4bd7c07a96a9a57b7a89b22cda01c", // hidden-8K to1K
    "57f41d58ddc8646b320be720089513105bbbe78faa2523b7b984c65b87501df6", // hidden-8K to4K
    "27c52bc44a86446dda46fa2f1075334798b26ce7e2c05b25263e7f3c9832536c", // hidden-8K to8K
    "c7828e262c14e7c472f703b5183a1461b134d084d6d98a8076427869a6c3efca", // hidden-bf16-8K to1K
    "59149b066b4275066580ded42da9f8ae5fb2d2c534dd8700146557204a060730", // hidden-bf16-8K to2K
    "c23c2a851615a9a88aff75558ded3541dc3a409b7ef4789006510f63f3facc7a", // hidden-bf16-8K to4K
    "4cfb22aebe12bdc59415afd52bbcc0046c473837ef2a9864771fbe66cae19a07", // hidden-bf16-8K to8K
    "6846620e8d35b06e116f691908c2d0f08c22885dffb20658e5b66daa9fe66ca3", // hidden-bf16
];
