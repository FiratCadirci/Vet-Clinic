# Gereksinim analizi ve izlenebilirlik

Kimlikler: **FG** = fonksiyonel gereksinim, **FOG** = fonksiyonel olmayan gereksinim. Harf, proje dokümanındaki modülü gösterir (A–L).

"Doğrulama" sütunu gereksinimi kanıtlayan otomatik testleri `Sınıf#metot` biçiminde verir. Testler `apps/api/src/test/java/org/codeflow/veterineryproject/**` altındadır:

- **IT** (`*IT`): entegrasyon testi. MockMvc ile gerçek HTTP isteği, gerçek PostgreSQL 17, Flyway migration'ları ve RLS'e tabi `vet_app` rolü. Her koşu geçici bir `vet_it_*` veritabanı açar.
- **Birim** (`*Test`): veritabanısız; alan kuralları ve tasarım desenleri.
- **Web** (`apps/web/src/**/*.test.ts`): Vitest.

Sonuçlar ve sayılar: [test-report.md](test-report.md).

## 1. Aktörler

| Aktör | Arayüz | Başlıca hedefi |
|---|---|---|
| Hayvan sahibi | Mobil (Expo) | Hayvanlarının sağlık geçmişi, aşı takvimi, randevu, bildirim ve faturaları |
| Veteriner hekim | Klinik web | Muayene, tanı, tedavi, reçete, aşı |
| Resepsiyon | Klinik web | Sahip/hasta kaydı, randevu, satış ve fatura |
| Klinik / şube yöneticisi | Klinik web | Personel ve yetki, şube, hizmet, stok, rapor, abonelik |
| Platform yöneticisi | Platform web | Klinikler, paketler, komisyon kuralları, gelir/komisyon raporu |
| Zamanlayıcı (sistem) | — | Aşı hatırlatması (her gün 09:00), abonelik süresi kontrolü (her gün 01:00) |

Klinik personelinin dört sistem rolü vardır (`V22__system_roles_and_permissions.sql`): `clinic_admin` (Klinik yöneticisi), `branch_manager` (Şube yöneticisi), `veterinarian` (Veteriner hekim), `receptionist` (Resepsiyon). Rol, kullanıcıya şube bazında atanır (`user_clinic_roles`).

## 2. Fonksiyonel gereksinimler

### A. Kullanıcı, klinik ve yetki yönetimi

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-A1 | Klinik kendi hesabını açar. Organizasyon, klinik grubu, ilk şube, sistem rolleri, klinik yöneticisi ve 14 günlük deneme aboneliği tek işlemde oluşur. Hata olursa hiçbiri oluşmaz. | IT `ClinicSignupIT#signup_createsOrganizationBranchAdminRolesAndTrialInOneStep_andReturnsSession`, `#signup_unknownPlanIs400AndCreatesNothing_invalidBodyIs400WithTurkishFieldErrors` |
| FG-A2 | Yönetici personeli e-posta ile davet eder. Davet linki e-postayla gider, 7 gün geçerlidir. Süresi dolan, iptal edilen ya da bilinmeyen davet reddedilir. Token veritabanında yalnız SHA-256 özetiyle tutulur. | IT `StaffInvitationIT#create_publishesEventWithRawToken_responseHasNoToken_thenPreviewAndAcceptOpenSession`, `#expiredRevokedAndUnknownInvitationsAreRejected`, `NotificationDeliveryIT#staffInvite_emailContainsAcceptLinkAndClinicName_tokenIsNotStoredInLog`; birim `StaffDomainTest#invitationToken_isRandomUrlSafe_andHashIsDeterministicSha256` |
| FG-A3 | Erişim role göre sınırlanır (klinik yöneticisi, şube yöneticisi, hekim, resepsiyon). Yetkisiz işlem 403 döner. | IT `AppointmentRulesIT#otherOrganizationGets404AndUnauthorizedRoleGets403`, `ExaminationFlowIT#role_receptionCannotStartAnyEncounterType`, `BillingSalesIT#receptionCanSell_veterinarianGets403`, `InventoryIT#veterinarianRoleCanReadButNotWriteStock` |
| FG-A4 | Personel yalnız atandığı şubeler adına işlem yapar. `X-Clinic-Id` başlığı JWT'deki şube listesinde değilse 403 döner. Aynı klinik grubundaki kardeş şubenin kaydı görülebilir ama değiştirilemez. | IT `TenantApiIT#apiRule2_clinicHeaderOfOtherClinic_returns403`, `EncounterIT#sibling_authorizedVetSeesOtherBranchEncounterButCannotChangeIt`, `StaffManagementIT#branchManagerOnlyManagesStaffOfOwnBranches`; birim `JwtAuthenticationFilterTest#shouldRejectWhenClinicHeaderIsNotInTokenClaim` |
| FG-A5 | Şube yöneticisi klinik yöneticisi rolü veremez, yalnız kendi şubelerine atama yapar. Son aktif klinik yöneticisi pasifleştirilemez. Kullanıcı kendini pasifleştiremez. | IT `StaffManagementIT#branchManagerCannotGrantClinicAdminOrTouchClinicAdmins_butManagesOwnBranchStaff`, `#lastActiveClinicAdminIsProtected`, `UserManagementIT#deactivate_lastActiveManagerOfClinicGroupIsRejected`, `#deactivate_selfIsRejected`; birim `RoleGrantPolicyTest#onlyClinicAdminGrantsClinicAdminRole`, `#branchManagerAssignsOnlyToOwnBranches` |

### B. Hayvan sahibi ve hasta profilleri

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-B1 | Sahip (müşteri) kaydı: kişi ya da işletme, ad, telefon, e-posta, adres. Telefon normalize edilir. Aynı telefon/e-posta ile ikinci kayıt onaysız 409 döner. Bir sahibin birden fazla hayvanı olur; birincil sahip devredilebilir. | IT `ClientRegistrationIT#create_person_normalizesPhoneAndBuildsDisplayName`, `#create_samePhoneOrEmail_returns409UntilConfirmed`, `AnimalRegistrationIT#owners_addPrimaryTransferAndEndRules`, `#clientContext_createLinksPrimaryOwner_andClientListShowsAnimals`; birim `ClientServiceTest#create_duplicateWithoutConfirm_throws409AndDoesNotInsert` |
| FG-B2 | Hasta kaydı: ad, tür, ırk, doğum tarihi, cinsiyet, mikroçip, alerjiler, kilo ve sağlık notları. Hasta numarası organizasyon içinde sıralı ve tekildir. Mikroçip organizasyon içinde tekildir. Irk türe ait olmalıdır. | IT `AnimalRegistrationIT#create_generatesPatientNoAndReturnsOwners`, `#create_patientNumbersAreUniqueUnderConcurrency`, `PatientRegistryIT#microchipIsUniqueWithinTheOrganization_butNotAcrossOrganizations`, `AnimalHealthIT#allergyCanBeAddedAndResolved`, `#weightsAreRecordedAndLatestShownInSummary`; birim `AnimalServiceTest#create_breedMustBelongToSpecies` |
| FG-B3 | Hayvan sahibi mobil hesap açtığında ve her girişinde, kliniklerdeki e-posta + normalize telefonu eşleşen müşteri kartları hesabına bağlanır (`vet.portal_link_owner_cards`). | IT `OwnerPortalIT#registrationLinksCardsInTwoOrganizationsByEmailAndNormalizedPhone`, `#cardOpenedAfterRegistrationIsLinkedOnNextLogin` |

### C. Elektronik muayene ve sağlık geçmişi

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-C1 | Muayene sabit adımlarla ilerler: kabul → inceleme → tanı → plan → kapatma (`ADMISSION → EXAMINATION → DIAGNOSIS → PLAN → CLOSED`). Atlanan ya da tekrarlanan adım 409 döner. | IT `EncounterIT#flow_validTransitionsReachClosed`, `#flow_invalidTransitionReturns409`; birim `EncounterStepTest#template_validSequenceMovesThroughAllStatuses`, `#template_skippingAStepIsConflict`, `#template_repeatingAStepIsConflict` |
| FG-C2 | Muayene türüne göre adımlar ve zorunlu alanlar değişir: genel, aşı ziyareti (tanı adımı yok, kilo/ısı zorunlu), acil (ısı ve uygulanan işlem zorunlu), cerrahi (anamnez/kilo zorunlu, operasyon notu yoksa uyarı). | IT `ExaminationFlowIT#flows_describeFourTypesWithTheirSteps`, `#vaccinationVisit_skipsDiagnosisAndRequiresVitals`, `#emergency_requiresTemperatureAndProcedure`, `#surgery_requiresHistoryAndWeightAndWarnsWithoutOperationNote`; birim `EncounterFlowTest#testForTypeGivenEncounterTypesReturnsMatchingFlow` |
| FG-C3 | Şikâyet, anamnez, fizik muayene, tanı, tedavi planı, uygulanan işlemler, hekim notu kaydedilir. Reçeteye yalnız ilaç ürünü eklenir. Ek dosya en fazla 10 MB ve PDF/JPEG/PNG olur (dosya imzası da denetlenir); yalnız kendi organizasyonundan indirilir. | IT `ExaminationFlowIT#prescription_addListDeleteAndOnlyMedication`, `#prescription_concurrentItemsShareOneHeader`, `EncounterIT#treatment_isAttachedWithNullableProductAndValidated`, `#attachment_uploadDownloadAndTenantIsolation`, `#attachment_typeSizeAndSignatureAreValidated` |
| FG-C4 | Kapatılmış muayene değiştirilemez ve silinemez (veritabanı trigger'ı); düzeltme için ek not (addendum) eklenir. Randevudan açılan muayene kapanınca randevu `COMPLETED` olur. Bir randevuda aynı anda tek açık muayene olur. | IT `EncounterIT#closedEncounter_cannotBeModifiedOrDeleted`, `#addendum_worksOnClosedEncounterAndKeepsOriginal`, `#appointment_closingEncounterCompletesAppointment`, `#appointment_secondOpenEncounterIsBlocked`, `ExaminationFlowIT#prescription_closedEncounterIsConflict`; birim `EncounterStepTest#template_closedEncounterRejectsEveryStep` |
| FG-C5 | Hastanın geçmişi (muayene, aşı, tedavi, randevu) kronolojik ve sayfalı listelenir. Görülemeyen kayıtlar (başka klinik grubu ya da `clinical.read` yetkisi yok) listeye girmez, türe göre sayısı bildirilir. | IT `PatientHistoryIT#historyIsChronologicalAndPaged`, `#otherGroupVeterinarianSeesOnlyOwnBranch_andLearnsHowManyAreHidden`, `#employeeWithoutClinicalPermissionSeesAppointmentsOnly_clinicalRecordsCounted`, `VaccinationIT#history_isChronologicalPagedAndCombinesEncounterVaccineAndTreatment`; birim `PatientHistoryServiceTest#hiddenIsTotalMinusVisiblePerType` |

### D. Aşı takvimi ve hatırlatma

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-D1 | Türe göre aşı protokolü taslağı üretilir (köpek, kedi, tavşan, kuş; diğer türler boş taslak). Doz sayısı, ilk doz yaşı, doz aralığı ve rapel tanımlıdır. | IT `VaccineTemplateIT#generate_producesDistinctUnapprovedDraftsPerSpecies`; birim `VaccineDraftFactoryTest#testForSpeciesGivenFourSpeciesReturnsSpecificFactories`, `#testCreateDraftGivenDogReturnsCoreSeries`, `VaccineScheduleFactoryTest#factory_picksSpeciesSpecificImplementation` |
| FG-D2 | Protokol hekim onayı olmadan kullanılamaz (tıbbi takvimi klinik doğrular). Kalem değişikliği yeni onaysız sürüm açar. Onaylı protokol silinemez. | IT `VaccineTemplateIT#record_withUnapprovedTemplateDoseIsRejected`, `#update_changingItemsResetsApproval`, `#delete_onlyUnusedDrafts`, `VaccinationIT#seed_defaultProtocolsAreDraftUntilVetApproves`, `#protocol_managementRequiresPermissionAndApprovalNeedsVetProfile` |
| FG-D3 | Aşı kaydında lot/seri ve uygulama tarihi tutulur. Ürün seçilirse stoktan FEFO ile düşer; yetersiz stokta 409 döner ve hiçbir şey yazılmaz. Eşzamanlı kayıtlar stoğu aşmaz. | IT `VaccineTemplateIT#record_keepsLotAndDateAndPublishesEvent`, `#record_withProductConsumesStockAndInsufficientStockWritesNothing`, `#record_concurrentStockConsumptionNeverOversells` |
| FG-D4 | Sonraki doz tarihi gerçekten yapılan önceki dozdan, seri aralığına ya da rapele göre hesaplanır; hekim vadeyi değiştirebilir. Yaklaşan ve geciken aşılar sahip bilgisiyle listelenir. | IT `VaccinationIT#nextDose_isComputedFromTemplateAndBoosterAfterLastDose`, `#due_overdueAndUpcomingAreListedAndLatestRecordSupersedesOlderOne`, `VaccineTemplateIT#schedule_chainsFromActuallyGivenDose`, `#due_listsUpcomingWithinWindowAndOverdueWithOwner`; birim `VaccineScheduleCalculatorTest#testCalculateGivenLateFirstDoseChainsFromActualDate`, `#testCalculateGivenCompletedSeriesComputesBooster` |
| FG-D5 | Her gün 09:00'da (Europe/Istanbul) 3 gün içinde vadesi gelen ya da geciken aşılar için sahibe uygulama içi + e-posta + push hatırlatma **bir kez** gider. Eşzamanlı koşular tek hatırlatma üretir. | IT `VaccineReminderIT#manualRun_upcomingAndOverdue_ownerNotifiedOnceOnAllChannels_secondRunSendsNothing`, `#concurrentScheduledRuns_produceASingleReminder`, `#manualRun_requiresAdminPermission_andOnlyProcessesCallersOrganization` |

### E. Randevu ve takvim

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-E1 | Hekim ve şube bazında haftalık çalışma saatleri tanımlanır. Hekim aynı saatte iki şubede çalışamaz (uygulama + veritabanı kısıtı). | IT `WorkingHoursIT#sameVeterinarianCannotWorkAtTwoBranchesAtTheSameTime`, `#databaseConstraintRejectsOverlapEvenWithoutTheApplication`, `ReceptionAppointmentIT#workingHoursAreEnforcedByTheDatabaseTrigger`; birim `StaffDomainTest#weeklySchedule_sortsSlotsAndRejectsInvalidOrOverlappingIntervals` |
| FG-E2 | Hizmet süresine göre uygun saatler 15 dakikalık adımlarla listelenir. Dolu, geçmiş ve mesai dışı saatler çıkarılır. | IT `AppointmentAvailabilityIT#slotsFollowServiceDurationAndStayInsideWorkingHours`, `#bookedSlotsAreExcluded_evenInAnotherClinicGroup_butCancelledOnesAreFree`, `#pastDaysAndPastHoursAreExcluded`; birim `SlotCalculatorTest#slotsStartEvery15MinutesAndTheServiceMustFitTheWindow`, `#busyIntervalsBlockOverlappingStartsButAdjacentSlotsStayFree` |
| FG-E3 | Aynı hekime ya da aynı hastaya çakışan randevu verilemez (`EXCLUDE` kısıtı), eşzamanlı istekler dahil. Bitişik randevu serbesttir. | IT `AppointmentRulesIT#sameVetOverlapIs409_andAdjacentSlotIsAllowed`, `#concurrentConflictingRequestsForTheSameVet_onlyOneSucceeds`, `ReceptionAppointmentIT#overlapConstraintsRejectSameAnimalAndSameVetAppointments` |
| FG-E4 | Randevu talebi (mobil), onay, erteleme, iptal (gerekçe zorunlu), gelmedi, kabul. Geçersiz durum geçişi 409 döner. Vefat etmiş hastaya randevu verilmez. | IT `AppointmentRulesIT#requestConfirmRescheduleAndCancelFlow`, `#invalidStatusTransitionsAre409`, `#deceasedPatient_cannotGetAppointmentOrEncounter`, `ReceptionAppointmentIT#cancelRequiresReasonAndFiltersByStatus`, `#lifecycleConfirmCheckInThenInvalidTransition`; birim `AppointmentStatusTest#finalStatesHaveNoTransitions` |

### F. Stok, ilaç ve mama

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-F1 | Ürün kartı: tür/kategori, barkod (organizasyon içinde tekil), birim, alış/satış fiyatı, KDV oranı, minimum stok. | IT `InventoryIT#productCrud_barcodeUniqueWithinOrganization` |
| FG-F2 | Stok şube bazındadır. Parti takipli üründe lot ve son kullanma tarihi zorunludur. | IT `InventoryIT#receipt_lotTrackedProductRequiresLotAndExpiry`, `#stockIsSeparatePerBranch` |
| FG-F3 | Stok girişi, sayım düzeltmesi, şubeler arası transfer ve hareket geçmişi. | IT `InventoryIT#adjustmentTransferAndMovementHistory` |
| FG-F4 | Stok asla sıfırın altına inmez (veritabanı stok guard trigger'ı). Çıkış son kullanma tarihi en yakın partiden yapılır (FEFO). Eşzamanlı çıkışlarda da tutarlıdır. | IT `InventoryIT#stockNeverGoesNegative_rejectedWith409AndNothingWritten`, `#consume_usesFefoOrderAndWritesPostedDispense`, `#concurrentConsumption_neverDrivesStockNegative`, `#stockGuard_secondConcurrentPostOfLastUnitIsRejected`; birim `FefoAllocationStrategyTest#takesEarliestExpiryFirstAndSplitsAcrossLots`, `#skipsExpiredAndEmptyLotsButAcceptsLotExpiringToday` |
| FG-F5 | Minimum stok ve yaklaşan son kullanma tarihi uyarısı (varsayılan 30 gün). Stok eşiğin altına inince şubenin stok yetkili personeline bildirim gider. | IT `InventoryIT#alerts_lowStockAndExpiringLots_andStockLowEvent`, `NotificationDeliveryIT#stockLow_onlyStockStaffOfThatBranchGetInAppAndCanReadIt` |

### G. Satış ve faturalama

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-G1 | Hizmet, aşı, ilaç ve mama kalemlerinden satış. Fiyatlar KDV hariçtir; indirim brütü aşamaz; KDV satır bazında hesaplanıp yarım kuruş yukarı yuvarlanır; toplam = brüt − indirim + KDV. Java, veritabanı ve web önizlemesi aynı test vektörlerini verir. | IT `BillingSalesIT#saleAcceptsServiceVaccineMedicationAndFoodLines_rejectsDiscountAboveGross`, `#lineAmountsGeneratedByDatabaseMatchSharedPricingVectors`; birim `LinePricingTest#everySharedVectorMatchesGrossDiscountNetTaxAndTotal`, `#saleTotalsAreSumOfLines_grossMinusDiscountPlusTaxEqualsTotal`; web `pricing.test.ts` |
| FG-G2 | Fatura kesimi tek transaction'da stoğu FEFO ile düşer, komisyonu yazar, numara verir (`vet.post_invoice_inventory_and_commission` trigger'ı). Hata olursa hiçbiri gerçekleşmez. Kesilmiş faturanın kalemleri değiştirilemez. | IT `BillingSalesIT#insufficientStock_returns409_andInvoiceCommissionStockAndCounterStayUnchanged`, `#issueSplitsLotTrackedLineByFefo_totalsPreserved`, `#concurrentIssuesOfLastUnits_onlyAvailableQuantitySucceeds_stockCommissionAndNumbersConsistent`, `#draftLinesCanBeReplacedInBulk_butNotAfterIssue`; birim `InvoiceLotAllocatorTest#tailSkipsQuantityAlreadyGivenToEarlierLinesOfSameProduct` |
| FG-G3 | Fatura numarası kesimde verilir; organizasyon bazında sıralı ve boşluksuzdur. | IT `BillingSalesIT#invoiceNumberIsAssignedAtIssue_sequentialAndGaplessPerOrganization` |
| FG-G4 | Tahsilat: kısmi → ödendi. Fazla ödeme ve taslağa ödeme reddedilir. Taslak iptal edilebilir. | IT `BillingSalesIT#payments_partialThenPaid_overpaymentAndDraftPaymentRejected`, `BillingIT#fullPaymentFlowDraftToPaid`, `#draftCanBeVoidedAndListFilters` |
| FG-G5 | PDF fatura/fiş taslağı (Türkçe karakterli, OpenPDF). Başka organizasyon 404 alır. | IT `BillingSalesIT#pdf_isApplicationPdfWithTurkishCharacters_andOtherOrganizationGets404` |

### H. Hayvan sahibi mobil uygulaması

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-H1 | Sahip yalnız kendi hayvanlarını (bağlı tüm kliniklerde), ziyaret özetlerini (hekim iç notları hariç) ve aşı takvimini görür. Başkasının kaydına ID ile erişim 404 döner. | IT `OwnerPortalIT#ownerSeesOnlyOwnAnimalsAcrossOrganizations`, `#foreignRecordsByIdAre404`, `#petProfileHasVisitSummaryWithoutInternalNotesVaccinationsAndSchedule` |
| FG-H2 | Şube → hizmet → hekim → gün → boş saat seçerek randevu talebi; kendi talebini iptal. Aynı saate eşzamanlı iki talepten yalnız biri başarılı olur. | IT `OwnerPortalIT#ownerPicksFreeSlotRequestsAppointmentAndCancelsIt`, `#concurrentRequestsForTheSameSlotOnlyOneSucceeds`, `#requestRulesDeceased409ForeignAnimal404MissingService400` |
| FG-H3 | Aşı yaklaşma bilgisi (personel takvimiyle aynı hesap), fatura geçmişi ve klinik iletişim bilgileri. | IT `OwnerPortalIT#invoicesListAndDetailWithTotals`, `#clinicsShowContactInfoOfLinkedOrganizationsOnly`; birim `PortalVaccineScheduleMapperTest#protocolDosesNextAndNearestDueAreCarriedOverUnchanged` |
| FG-H4 | Sahip token'ı (`OWNER_ACCESS`) personel API'sini, personel/platform token'ı portal API'sini kullanamaz. | IT `OwnerPortalIT#ownerTokenCannotUseStaffApiAndStaffTokenCannotUsePortal`; birim `OwnerAuthenticationFilterTest#staffAndPlatformTokensAreRejectedOnPortal`, `#ownerTokenIsNotAStaffAccessToken` |

### I. Bildirim ve hatırlatma

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-I1 | Randevu onayı/iptali/ertelenmesi, aşı kaydı ve hatırlatması, kritik stok, fatura kesimi ve personel daveti olaylarında uygulama içi, e-posta ve push bildirimi. Olaylar transaction commit'inden sonra işlenir. | IT `NotificationDeliveryIT#appointmentConfirmed_ownerGetsInAppEmailAndPush`, `#appointmentCancelledAndRescheduled_ownerIsNotified_otherTransitionsAreSilent`, `#vaccineRecorded_ownerGetsNextDoseDate_ownerWithoutAppAccountGetsEmailOnly`, `InvoiceIssuedNotificationIT#issuedInvoice_ownerGetsInAppEmailAndPush_withNumberAndTotal`, `EncounterIT#events_arePublishedOnlyAfterCommit` |
| FG-I2 | Kullanıcı olay ve kanal bazında bildirim tercihlerini yönetir (personel ve sahip). | IT `NotificationPreferenceIT#disabledInAppPreference_stockAlertIsSkippedForThatUserOnly`, `#ownerDisabledPush_pushIsNotSentButInAppAndEmailAre`, `OwnerPortalIT#preferencesApplyToEveryLinkedOrganization`; birim `NotificationServiceTest#disabledPreference_isSkippedAndNeverDelivered` |
| FG-I3 | Her gönderim kaydedilir (kanal, alıcı, durum, hata). Yönetici yalnız kendi organizasyonunun kayıtlarını sayfalı ve filtreli görür. | IT `NotificationDeliveryIT#deliveries_adminSeesOwnOrganizationFilteredAndPaged_otherOrgAndUnauthorizedCannot`; birim `NotificationServiceTest#storedBodyIsUsedForTheLog_realBodyGoesToTheChannel` |
| FG-I4 | Bildirim hatası (SMTP kapalı, cihaz kayıtlı değil) iş işlemini bozmaz; hata gönderim kaydına yazılır, diğer kanallar çalışır. | IT `NotificationDeliveryIT#smtpDown_appointmentStillConfirmed_emailLoggedAsFailed_inAppStillSent`, `#deviceNotRegistered_tokenIsDeleted_pushFailed_appointmentUnaffected`; birim `NotificationServiceTest#failingChannelIsRecordedAsFailed_otherChannelsStillDeliver_noExceptionEscapes`, `NotificationDispatcherTest#failingComposerIsLoggedAndSwallowed_nextJobsStillRun`, `PushChannelTest#deviceNotRegistered_tokenIsRemoved_partialSuccessStillCountsAsSent` |

### J. Çok şubeli kayıt ve yetkilendirme

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-J1 | Aynı klinik grubundaki şubeler ortak hasta/sahip kaydı ve geçmişi paylaşır. Birden çok şubeye atanmış hekim tüm atandığı şubelerin kayıtlarını görür; başka gruptaki hekim göremez. | IT `PatientHistoryIT#allBranchVeterinarianSeesBothBranches_nothingHidden`, `#siblingBranchVeterinarianSeesItsGroup_otherGroupIsHiddenAndCounted`, `ClinicGroupIsolationIT#branchesOfSameGroupShareClientsAndAnimals`, `#otherGroupAndOtherOrganizationCannotSeeClientsOrAnimals`, `EncounterIT#sibling_employeeWithoutClinicalPermissionCannotSee` |
| FG-J2 | Randevu, çalışma saati ve stok şube bazında ayrıdır; başka şubeye kayıt eklenemez (RLS `WITH CHECK`). | IT `InventoryIT#stockIsSeparatePerBranch`, `TenantRlsIT#rule2_insert_cannotInsertAppointmentIntoOtherClinicBranch_withCheck`, `AppointmentAvailabilityIT#veterinarianWithoutWorkingHoursAtTheBranchHasNoSlots`, `BillingSalesIT#branchScope_otherGroupCannotSeeSale_otherOrganizationGets404` |
| FG-J3 | Personel yetki matrisi (Türkçe rol adları ve yetki açıklamaları) görüntülenir. | IT `StaffManagementIT#permissionMatrix_listsTurkishRoleNamesAndPermissionDescriptions_forAnyStaff`, `UserManagementIT#roles_listsOnlyOwnOrganizationRolesWithPermissionCodes` |
| FG-J4 | Kayıt görüntüleme (hasta, sahip, muayene) ve kritik değişiklikler denetim izine yazılır. Başarısız görüntüleme (404/403) yazılmaz. Tıbbi içerik denetim izine girmez. | IT `AuditTrailIT#viewingPatientClientAndEncounter_isWrittenToTrail`, `#criticalChange_viaApi_appearsInTrail`, `#failedViews_notFoundOrForbidden_areNotWritten`, `EncounterIT#audit_recordsCloseWithActorAndNoMedicalContent`; birim `AccessAuditRuleTest#criticalRecordPaths_matchWithEntityId` |

### K. Abonelik ve komisyon

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-K1 | Aylık/yıllık paket. Aktif şube ve kullanıcı limitleri şube açılışında, davet kabulünde ve kullanıcı aktivasyonunda uygulanır (eşzamanlı kabuller dahil). | IT `SubscriptionIT#current_showsPlanPeriodRenewalLimitsAndUsage_andActivePlans`, `BranchManagementIT#newBranchOpensInSameClinicGroup_creatorIsAssigned_andActiveBranchLimitIsEnforced`, `StaffInvitationIT#userLimit_appliesToInvitationAcceptanceAndActivation`, `#concurrentAcceptances_cannotExceedUserLimit`; birim `PlanCapacityTest#branchesOrUsersAboveLimit_isRejectedWithCodeAndDetails` |
| FG-K2 | Kullanım yeni paketin limitlerini aşıyorsa paket düşürülemez (409, hiçbir şey değişmez). | IT `SubscriptionIT#changePlan_downgradeBelowUsageIs409AndChangesNothing_fittingPlanAndPeriodChangeApplies` |
| FG-K3 | Simüle ödeme yenileme tarihini bir dönem ileri alır ve faturalama olayı yazar. Süresi dolan abonelik her gün 01:00'de gecikmiş (`PAST_DUE`) olur. İptal dönem sonunda geçerli olur. | IT `SubscriptionIT#simulatedPayment_movesRenewalOnePeriodForward_andRecordsBillingEvent`, `#renewalJob_marksOnlyEndedPeriodsPastDue_perOrganization_andIsIdempotent`, `#cancel_takesEffectAtPeriodEnd_secondCancelIs409_paymentRevokesCancellation`; birim `BillingCycleTest#runningSubscription_paidEarly_extendsFromCurrentPeriodEnd`, `#monthEndIsClampedInIstanbulTime` |
| FG-K4 | Komisyon yalnız mama ve ilaç kalemlerinden, platform kuralına göre hesaplanır (hizmet, aşı ve ücretsiz kalem hariç). Deneme aboneliğinde komisyon alınmaz. Klinik oturumu komisyon kurallarını doğrudan SQL ile bile değiştiremez. | IT `BillingSalesIT#commission_foodAndMedicationLinesCharged_serviceVaccineAndFreeLinesNot`, `#commission_trialSubscriptionWaived_activeSubscriptionCharged`, `PlatformPanelIT#clinicSession_cannotWriteCatalogTables_evenWithDirectSql`; birim `CommissionPolicySelectorTest#trialSubscriptionGetsNoCommissionPolicy`, `#policyCodesMatchTheValuesTheTriggerUnderstands` |
| FG-K5 | Platform yöneticisi klinikleri (tıbbi veri olmadan), paketleri ve komisyon kurallarını yönetir; ay ve klinik bazında gelir/komisyon raporunu görür. İşlemleri platform erişim günlüğüne yazılır. | IT `PlatformPanelIT#tenants_listPlanStatusAndUsage_withoutMedicalData`, `#plans_crud_validation_conflicts_andPlatformLog`, `#commissionRules_crud_validation_andRecordedAdmin`, `#revenueAndCommissionReports_sumKnownDataExactly_byMonthAndClinic` |

### L. Raporlama ve denetim

| No | Gereksinim | Doğrulama |
|---|---|---|
| FG-L1 | Muayene sayısı, randevu doluluk oranı (çalışma saatinden), aşı gecikmeleri, stok hareketleri, ürün satışları, şube performansı. Şube kullanıcısı yalnız kendi şubelerini görür. Yönetim paneli rol yetkisine göre kart gösterir. | IT `ReportIT#examinations_byDayBranchVetAndType_localDays`, `#occupancy_perVetAndBranch_fromWorkingHours`, `#overdueVaccinations_latestDoseOnly_excludesDeceased`, `#stockMovements_netQuantityPerProductAndType`, `#sales_byItemAndDay_onlyIssuedSalesInvoices`, `#branchPerformance_examsAppointmentsRevenueOccupancy`, `#branchUser_defaultsToOwnBranches_andCannotRequestSiblingBranch`, `DashboardIT#receptionist_seesOnlyPermittedCards`; birim `OccupancyCalculatorTest#noCapacity_rateIsZero_andRoundingIsHalfUp` |
| FG-L2 | Kritik değişikliklerin denetim izi kaydı; işlem, varlık, kullanıcı, kayıt kimliği ve tarihe göre filtrelenir. Varsayılan 100, en fazla 500 kayıt. Şube kullanıcısı kendi şubesinin kayıtlarını görür. | IT `AuditTrailIT#filters_byActionEntityUserEntityIdAndDate_withUserAndBranchNames`, `#limit_defaultsTo100_maxIs500`, `#branchUser_seesOnlyOwnBranchAndOrganizationLevelEntries`, `#unauthorizedRoles_forbidden` |

## 3. Kullanım senaryoları

**Senaryo 1: Hasta kaydı ve muayene**
1. Resepsiyon sahibi (müşteri) ve hayvanı kaydeder (FG-B1, FG-B2).
2. Hekim randevudan ya da hasta sayfasından muayeneyi başlatır ve türünü seçer (FG-C2).
3. Hekim adımları sırayla doldurur: şikâyet/anamnez → fizik muayene → tanı → tedavi planı (FG-C1, FG-C3).
4. Reçete ve gerekirse ek dosya ekler, muayeneyi kapatır. Randevu `COMPLETED` olur (FG-C3, FG-C4).
5. Hasta geçmişi güncellenir (FG-C5). Sahip mobilde ziyaret özetini görür (FG-H1).

**Senaryo 2: Aşı hatırlatması**
1. Hekim onaylı protokolden aşıyı lot numarasıyla kaydeder; ürün seçildiyse stok düşer (FG-D2, FG-D3).
2. Sistem sonraki doz tarihini hesaplar ve `VaccineRecordedEvent` yayınlar; sahibe bildirim gider (FG-D4, FG-I1).
3. Vade yaklaşınca ya da geçince günlük görev sahibe bir kez uygulama içi, e-posta ve push hatırlatması gönderir (FG-D5).

**Senaryo 3: Randevu**
1. Sahip mobilde hayvanını, şubeyi, hizmeti, hekimi ve günü seçer, boş saatleri görür (FG-E2, FG-H2).
2. Talep `REQUESTED` olarak oluşur. Saat bu arada dolduysa 409 döner (FG-E3).
3. Resepsiyon talebi onaylar (FG-E4), sahip bildirim alır (FG-I1).
4. Randevu şubenin takviminde görünür.

**Senaryo 4: Stok ve satış**
1. Resepsiyon satış taslağına hizmet, mama ve ilaç kalemleri ekler (FG-G1).
2. "Faturayı kes": tek transaction'da stok FEFO ile düşer, komisyon yazılır, numara verilir (FG-F4, FG-G2, FG-G3, FG-K4).
3. Tahsilat alınır, PDF fatura üretilir (FG-G4, FG-G5). Sahibe fatura bildirimi gider (FG-I1).
4. Stok minimumun altına inerse şubenin stok yetkili personeline uyarı gider (FG-F5).

**Senaryo 5: Çok şubeli kullanım**
1. Hasta bir klinik grubunun şubesinde kayıtlıdır, başka bir şubede acil muayene olur.
2. Her iki şubeye atanmış hekim iki kaydı da görür. Başka klinik grubundaki hekim yalnız kendi grubunu görür ve kaç kaydın gizlendiğini öğrenir. Klinik yetkisi olmayan rol yalnız randevuları görür (FG-J1, FG-C5).
3. Başka organizasyon aynı kayıt kimliğiyle istek yaparsa 404 alır (FOG-1).

**Senaryo 6: Abonelik**
1. Klinik yöneticisi paket ve dönem seçer, simüle ödeme yapar (FG-K1, FG-K3).
2. Sistem limitleri ve yenileme tarihini izler; süresi dolan abonelik gecikmiş olur (FG-K2, FG-K3).
3. Platform yöneticisi gelir ve komisyon raporunu görür (FG-K5).

## 4. Fonksiyonel olmayan gereksinimler

| No | Kategori | Gereksinim | Doğrulama / uygulama |
|---|---|---|---|
| FOG-1 | Güvenlik | Farklı organizasyonun ya da klinik grubunun kaydına nesne kimliğiyle erişim reddedilir ve "yok" ile aynı yanıtı (404) alır. Tüm tenant tablolarında `FORCE ROW LEVEL SECURITY` vardır; bağlamsız sorgu sıfır satır döner. | IT `TenantApiIT#apiRule3_getByIdOfOtherOrganizationAppointment_returns404NotForbidden`, `#apiRule2_nonexistentIdAndOtherTenantIdLookIdentical`, `AllTablesTenantIsolationIT#everyTableIsEitherTenantTableWithForcedRlsAndPolicyOrExplicitlyListedAsNonTenant`, `#otherOrganizationRowsAreInvisible_inEveryTableWithOrganizationId`, `TenantRlsIT#rule3_select_orgAUserCannotReadOrgBEvenByClaimingOrgBContext`, `#rule4_noContext_selectReturnsZeroRowsWithoutError` ([ADR-0004](adr/0004-tenant-izolasyonu-rls.md)) |
| FOG-2 | Güvenlik | Parolalar BCrypt ile saklanır (`SecurityConfig#passwordEncoder`). Refresh token'lar yalnız özetiyle tutulur ve döndürülür; yeniden kullanılan token tüm aileyi iptal eder. Varsayılan reddet (`anyRequest().authenticated()`) + `@PreAuthorize` ile RBAC. HTTPS: Caddy TLS + HSTS (`deploy/Caddyfile`). | birim `RefreshTokenServiceTest#shouldIssueTokenAndStoreOnlyHash`, `#reuseOfRevokedTokenShouldRevokeWholeFamily`, `JwtTokenServiceTest#shouldRejectTokenSignedWithAnotherKey`, `#shouldNotAcceptPlatformTokenAsTenantTokenAndViceVersa`, `JwtAuthenticationFilterTest#shouldReturn401WhenTokenInvalid`; HTTPS: Docker `https` servisi (manuel) ([ADR-0010](adr/0010-jwt-uc-token-turu.md)) |
| FOG-3 | Güvenilirlik | Eşzamanlı randevu, satış, stok, hasta numarası ve davet kabulünde veri tutarlı kalır. Havuzdaki bağlantı önceki isteğin tenant bağlamını taşımaz. | IT `AppointmentRulesIT#concurrentConflictingRequestsForTheSameVet_onlyOneSucceeds`, `BillingSalesIT#concurrentIssuesOfLastUnits_onlyAvailableQuantitySucceeds_stockCommissionAndNumbersConsistent`, `InventoryIT#concurrentConsumption_neverDrivesStockNegative`, `AnimalRegistrationIT#create_patientNumbersAreUniqueUnderConcurrency`, `TenantRlsIT#rule4_pooledConnectionReuse_doesNotLeakPreviousRequestContext` |
| FOG-4 | Güvenilirlik | Bildirim / e-posta / push hataları iş işlemini bozmaz; olaylar commit sonrası ayrı iş parçacığında işlenir, kapanışta yarım kalan iş beklenir. | IT `NotificationDeliveryIT#smtpDown_appointmentStillConfirmed_emailLoggedAsFailed_inAppStillSent`; birim `NotificationDispatcherTest#failingComposerIsLoggedAndSwallowed_nextJobsStillRun`, `#shutdownWaitsForInFlightNotificationJobs` ([ADR-0006](adr/0006-olay-tabanli-bildirim.md)) |
| FOG-5 | Güvenilirlik | Veritabanı yedeklenip geri yüklenebilir. | `npm run db:backup` / `npm run db:restore` (`scripts/db-backup.mjs`, `pg_dump`/`pg_restore`). Manuel denendi, otomatik testi yok. |
| FOG-6 | Kullanılabilirlik | Arayüz tamamen Türkçe. Hata ve doğrulama mesajları Türkçe ve alan bazında. Tarih-saat yanıtları `yyyy-MM-dd HH:mm` (Europe/Istanbul). | IT `ClinicSignupIT#signup_unknownPlanIs400AndCreatesNothing_invalidBodyIs400WithTurkishFieldErrors`, `DateTimeFormatIT#responses_encounterAndHistoryUseDateHourMinuteOnly`; birim `ApiDateTimeTest#format_showsOnlyDateHourAndMinuteInApiZone` |
| FOG-7 | Kullanılabilirlik | Rol, yetkisi olmadığı menü ve butonları görmez (web `can(permission)`, `layout/nav.ts`). Sunucu yine de 403 ile korur (FG-A3). | Web arayüzünde manuel denendi; menü filtresinin otomatik testi yok. |
| FOG-8 | Performans | Listeler sayfalanır: varsayılan 20, en fazla 200 kayıt (`PaginationUtils`). Denetim izi varsayılan 100, en fazla 500 kayıt. Sorgular `organization_id` / `clinic_id` indeksleriyle çalışır (V1, V24, V31 ve modül migration'ları). Web sayfaları ihtiyaç anında yüklenir (`router.tsx`, `lazy`). | IT `PatientRegistryIT#ownerAndPatientListsArePagedWithAtMost200Rows`, `AuditTrailIT#limit_defaultsTo100_maxIs500` |
| FOG-9 | Desteklenebilirlik | Katmanlı modüler yapı: yeni muayene türü, bildirim kanalı, komisyon politikası, stok ayırma stratejisi ya da aşı fabrikası mevcut kodu değiştirmeden eklenir. | [solid.md](solid.md) (OCP), [ADR-0001](adr/0001-katmanli-moduler-monolit.md); birim `EncounterFlowTest`, `VaccineDraftFactoryTest`, `CommissionPolicySelectorTest` |
| FOG-10 | Gerçekleştirim | Backend Java 21 + Spring Boot 3 (proje dokümanındaki ASP.NET Core / NestJS / FastAPI ile eşdeğer katmanlı REST çerçevesi). Web React 19 + TypeScript, mobil Expo (React Native) + TypeScript. Veritabanı PostgreSQL 17. Kod kalitesi: derleme + testler + web tip kontrolü/lint, GitHub Actions CI. | `.github/workflows/ci.yml` ([ADR-0002](adr/0002-spring-boot-java21.md), [ADR-0007](adr/0007-expo-react-native-mobil.md)) |
| FOG-11 | Arayüz | REST/JSON API (`/api/v1/**`, `/api/auth/**`, `/api/platform/**`, `/api/portal/**`), OpenAPI dokümanı (`/v3/api-docs`, Swagger UI `/swagger-ui.html`). Web ve mobil aynı API'yi kullanır. | `docs/openapi.json` (çalışan API'den `docs/scripts/export-openapi.mjs` ile) |
| FOG-12 | Paketleme | Docker Compose ile kurulum: `db` (PostgreSQL 17), `mail` (Mailpit); `--profile app` ile `api`, `web` (nginx) ve `https` (Caddy). | `docker-compose.yml` (manuel) |
| FOG-13 | Yasal (KVKK) | Veri minimizasyonu: olaylar yalnız kimlik taşır, denetim izine ve platform paneline tıbbi içerik girmez, portal hekim iç notlarını göstermez, davet token'ı loglanmaz. Kayıt görüntüleme denetim izine yazılır. Veri tenant dışına çıkmaz. | IT `EncounterIT#audit_recordsCloseWithActorAndNoMedicalContent`, `PlatformPanelIT#tenants_listPlanStatusAndUsage_withoutMedicalData`, `OwnerPortalIT#petProfileHasVisitSummaryWithoutInternalNotesVaccinationsAndSchedule`, `AuditTrailIT#viewingPatientClientAndEncounter_isWrittenToTrail` |

## 5. İzlenebilirlik özeti

| Modül | Gereksinim | Otomatik testle doğrulanan |
|---|---|---|
| A | FG-A1…A5 | 5 / 5 |
| B | FG-B1…B3 | 3 / 3 |
| C | FG-C1…C5 | 5 / 5 |
| D | FG-D1…D5 | 5 / 5 |
| E | FG-E1…E4 | 4 / 4 |
| F | FG-F1…F5 | 5 / 5 |
| G | FG-G1…G5 | 5 / 5 |
| H | FG-H1…H4 | 4 / 4 |
| I | FG-I1…I4 | 4 / 4 |
| J | FG-J1…J4 | 4 / 4 |
| K | FG-K1…K5 | 5 / 5 |
| L | FG-L1…L2 | 2 / 2 |
| **Toplam FG** | 51 | **51 / 51** |
| FOG | FOG-1…13 | 9 / 13 tam otomatik. FOG-2'nin HTTPS kısmı, FOG-5 (yedekleme), FOG-7 (menü gizleme) ve FOG-12 (Docker) manuel doğrulanır. |
