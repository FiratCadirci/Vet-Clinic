# Test raporu

> `docs/scripts/test-report.mjs` ile **otomatik üretildi**: 16.11.2026 01:42:33. Backend koşusu: 16.11.2026 01:39:48. Elle düzenlemeyin.

| Test türü | Sınıf / dosya | Toplam | Başarılı | Başarısız | Atlanan | Süre |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Backend birim testleri (`*Test`, DB'siz: desenler, alan kuralları, güvenlik) | 43 | 209 | 209 | 0 | 0 | 3.0 sn |
| Backend entegrasyon testleri (`*IT`, MockMvc + gerçek PostgreSQL + RLS) | 44 | 360 | 360 | 0 | 0 | 140.7 sn |
| Web birim testleri (Vitest) | 3 | 38 | 38 | 0 | 0 | — |
| **Toplam** | | **607** | **607** | **0** | **0** | |

**Yöntem** (gerekçe: [ADR-0011](adr/0011-test-stratejisi.md)):

- **Birim testleri** desen ve alan sınıflarını veritabanısız doğrular (JUnit 5 + Mockito): `EncounterFlow`, `VaccineScheduleFactory`, `CommissionPolicySelector`, `FefoAllocationStrategy`, `PushChannel`, `RoleGrantPolicy`, `LinePricing` vb.
- **Entegrasyon testleri** (`*IT`) uygulamayı gerçek Spring bağlamı ve MockMvc ile çalıştırır. Her koşu Docker'daki PostgreSQL 17 üzerinde geçici bir `vet_it_*` veritabanı açar, Flyway migration'larını (V1–V31) uygular, sorguları RLS'e tabi `vet_app` rolüyle yapar ve sonunda veritabanını siler. Böylece RLS politikaları, EXCLUDE kısıtları ve trigger'lar gerçekten sınanır.
- **Eşzamanlılık testleri** aynı anda paralel istek göndererek kısıtların ve satır kilitlerinin doğru çalıştığını kanıtlar.
- **Web testleri** (Vitest) fiyat hesabının backend ile aynı sonucu verdiğini ve biçimlendirmeyi doğrular.
- Çalıştırma: `node scripts/gradle.mjs test` (backend), `cd apps/web && npx vitest run` (web), ya da `npm test`.

## Kritik doğrulamalar

Proje dokümanındaki kritik doğrulamalar ve bunları kanıtlayan testler (test adından eşlenir). Gereksinim bazında tam eşleme: [requirements.md](requirements.md).

| Doğrulama | Test | Durum | Örnek testler |
|---|:-:|:-:|---|
| Çakışan randevular engellenir (eşzamanlı istekler dahil) | 9 | Geçti | `AppointmentRulesIT#sameVetOverlapIs409_andAdjacentSlotIsAllowed`, `AppointmentRulesIT#concurrentConflictingRequestsForTheSameVet_onlyOneSucceeds`, `ReceptionAppointmentIT#overlapConstraintsRejectSameAnimalAndSameVetAppointments`, `ReceptionAppointmentIT#overlappingSlotIsRejectedAndRescheduleWorks` ve 5 test daha |
| Stok sıfırın altına inmez | 6 | Geçti | `BillingSalesIT#insufficientStock_returns409_andInvoiceCommissionStockAndCounterStayUnchanged`, `FefoAllocationStrategyTest#returnsPartialPlanWhenStockIsInsufficient`, `InventoryIT#stockGuard_secondConcurrentPostOfLastUnitIsRejected`, `InventoryIT#stockNeverGoesNegative_rejectedWith409AndNothingWritten` ve 2 test daha |
| Farklı tenant kayıtlarına nesne kimliğiyle erişim reddedilir (404) | 42 | Geçti | `AnimalHealthIT#permissionsAndIsolation`, `AnimalRegistrationIT#byChip_findsAnimalWithOwners_and404WhenUnknown`, `AnimalRegistrationIT#visibility_siblingSees_otherGroupAndOrganizationGet404`, `AppointmentRulesIT#otherOrganizationGets404AndUnauthorizedRoleGets403` ve 38 test daha |
| Eşzamanlı satış ve stok çıkışında stok ve komisyon tutarlı kalır | 3 | Geçti | `BillingSalesIT#concurrentIssuesOfLastUnits_onlyAvailableQuantitySucceeds_stockCommissionAndNumbersConsistent`, `InventoryIT#stockGuard_secondConcurrentPostOfLastUnitIsRejected`, `InventoryIT#concurrentConsumption_neverDrivesStockNegative` |
| Şubeler arası yetkili erişim, yetkisiz şube erişimi reddi | 51 | Geçti | `AnimalRegistrationIT#visibility_siblingSees_otherGroupAndOrganizationGet404`, `AppointmentAvailabilityIT#bookedSlotsAreExcluded_evenInAnotherClinicGroup_butCancelledOnesAreFree`, `ReceptionAppointmentIT#writeWithoutClinicHeaderIsRejected`, `AuditTrailIT#branchUser_seesOnlyOwnBranchAndOrganizationLevelEntries` ve 47 test daha |
| Rol tabanlı erişim: yetkisiz rol 403 | 33 | Geçti | `AnimalHealthIT#permissionsAndIsolation`, `AnimalRegistrationIT#permissions_readerReadsButCannotWrite_limitedCannotRead`, `AppointmentAvailabilityIT#validationNotFoundAndPermissions`, `AppointmentClinicalSummaryIT#summary_requiresAuthenticationAndClinicalPermission` ve 29 test daha |
| Aşı hatırlatması (zamanında, bir kez, doğru kişiye) | 3 | Geçti | `VaccineReminderIT#manualRun_requiresAdminPermission_andOnlyProcessesCallersOrganization`, `VaccineReminderIT#manualRun_upcomingAndOverdue_ownerNotifiedOnceOnAllChannels_secondRunSendsNothing`, `VaccineReminderIT#concurrentScheduledRuns_produceASingleReminder` |
| Abonelik ve komisyon kayıtları | 31 | Geçti | `CommissionPolicySelectorTest#trialSubscriptionGetsNoCommissionPolicy`, `CommissionPolicySelectorTest#[1] status=null`, `CommissionPolicySelectorTest#[2] status=ACTIVE`, `CommissionPolicySelectorTest#[3] status=PAST_DUE` ve 27 test daha |
| Tasarım desenleri (birim) | 60 | Geçti | `AccessAuditRuleTest#listsSubResourcesAndNonUuidSegments_doNotMatch`, `AccessAuditRuleTest#criticalRecordPaths_matchWithEntityId`, `CommissionPolicySelectorTest#trialSubscriptionGetsNoCommissionPolicy`, `CommissionPolicySelectorTest#[1] status=null` ve 56 test daha |

## Test senaryoları (sınıf bazında)

Yol: `apps/api/src/test/java/org/codeflow/veterineryproject/<modül>/...`. Senaryo adı test metodunun adıdır (`@DisplayName` varsa Türkçe açıklaması).

### Uygulama (`kök`): 1/1

**VeterineryProjectApplicationTests** · entegrasyon · 1/1 · 11.8 sn

| | Senaryo |
|:-:|---|
| Geçti | `contextLoads` |

### Hasta hayvan (`animal`): 24/24

**AnimalHealthIT** · entegrasyon · 5/5 · 4.6 sn

| | Senaryo |
|:-:|---|
| Geçti | `futureOrInvalidWeightRejected` |
| Geçti | `chipValidationAndDuplicate` |
| Geçti | `allergyCanBeAddedAndResolved` |
| Geçti | `permissionsAndIsolation` |
| Geçti | `weightsAreRecordedAndLatestShownInSummary` |

**AnimalRegistrationIT** · entegrasyon · 14/14 · 14.4 sn

| | Senaryo |
|:-:|---|
| Geçti | `deceased_rules` |
| Geçti | `create_generatesPatientNoAndReturnsOwners` |
| Geçti | `byChip_findsAnimalWithOwners_and404WhenUnknown` |
| Geçti | `permissions_readerReadsButCannotWrite_limitedCannotRead` |
| Geçti | `create_patientNumbersAreUniqueUnderConcurrency` |
| Geçti | `clientContext_inactiveClientIs422` |
| Geçti | `update_changesFieldsButNotSpecies_andValidatesBreed` |
| Geçti | `create_validation` |
| Geçti | `species_andBreeds` |
| Geçti | `visibility_siblingSees_otherGroupAndOrganizationGet404` |
| Geçti | `create_ownerRules` |
| Geçti | `list_searchByNamePatientNoAndOwner_andClientAnimals` |
| Geçti | `clientContext_createLinksPrimaryOwner_andClientListShowsAnimals` |
| Geçti | `owners_addPrimaryTransferAndEndRules` |

**AnimalServiceTest** · birim · 5/5 · 0.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `create_requiresExactlyOnePrimaryContact` |
| Geçti | `create_formatsPatientNumberFromCounter` |
| Geçti | `create_breedMustBelongToSpecies` |
| Geçti | `create_inactiveClientIsRejected` |
| Geçti | `markDeceased_rejectsFutureAndRepeatedDates` |

### Randevu (`appointment`): 43/43

**AppointmentAvailabilityIT** · entegrasyon · 6/6 · 2.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `slotsFollowServiceDurationAndStayInsideWorkingHours` |
| Geçti | `bookingOptionsListActiveServicesAndBranchVeterinarians` |
| Geçti | `bookedSlotsAreExcluded_evenInAnotherClinicGroup_butCancelledOnesAreFree` |
| Geçti | `validationNotFoundAndPermissions` |
| Geçti | `pastDaysAndPastHoursAreExcluded` |
| Geçti | `veterinarianWithoutWorkingHoursAtTheBranchHasNoSlots` |

**AppointmentClinicalSummaryIT** · entegrasyon · 5/5 · 1.5 sn

| | Senaryo |
|:-:|---|
| Geçti | `summary_requiresAuthenticationAndClinicalPermission` |
| Geçti | `summary_includesEncounterTreatmentsAndVaccinations` |
| Geçti | `summary_unknownAndForeignAppointmentsAreNotFound` |
| Geçti | `summary_withoutEncounterIsEmpty` |
| Geçti | `summary_excludesWalkInEncountersOfSameAnimal` |

**AppointmentResponseSerializationTest** · birim · 1/1 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `appointmentTimesAreSerializedAsIso8601WithIstanbulOffset` |

**AppointmentRulesIT** · entegrasyon · 6/6 · 2.8 sn

| | Senaryo |
|:-:|---|
| Geçti | `deceasedPatient_cannotGetAppointmentOrEncounter` |
| Geçti | `otherOrganizationGets404AndUnauthorizedRoleGets403` |
| Geçti | `sameVetOverlapIs409_andAdjacentSlotIsAllowed` |
| Geçti | `concurrentConflictingRequestsForTheSameVet_onlyOneSucceeds` |
| Geçti | `requestConfirmRescheduleAndCancelFlow` |
| Geçti | `invalidStatusTransitionsAre409` |

**AppointmentServiceTest** · birim · 3/3 · 0.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `listRejectsUnknownAppointmentStatus` |
| Geçti | `listNormalizesMultipleStatusesAndIgnoresBlankFilters` |
| Geçti | `listRejectsAnInvalidTimeWindowBeforeQuerying` |

**AppointmentStatusTest** · birim · 3/3 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `bookedCanCheckInButNotComplete` |
| Geçti | `checkedInOnlyCancellable` |
| Geçti | `finalStatesHaveNoTransitions` |

**ReceptionAppointmentIT** · entegrasyon · 12/12 · 2.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `writeWithoutClinicHeaderIsRejected` |
| Geçti | `lifecycleConfirmCheckInThenInvalidTransition` |
| Geçti | `workingHoursAreEnforcedByTheDatabaseTrigger` |
| Geçti | `overlapConstraintsRejectSameAnimalAndSameVetAppointments` |
| Geçti | `patchLifecycleCreatesAndClosesTheLinkedEncounter` |
| Geçti | `permissionAndAuthChecks` |
| Geçti | `patchTransitionsAreAuthorizedAndOrganizationIsolated` |
| Geçti | `patchCancelRequiresAndPersistsCancellationReason` |
| Geçti | `listSupportsVetTypeChannelOwnerAndMultipleStatuses` |
| Geçti | `cancelRequiresReasonAndFiltersByStatus` |
| Geçti | `overlappingSlotIsRejectedAndRescheduleWorks` |
| Geçti | `dailyAndWeeklyCalendarIncludeAppointmentsOverlappingTheWindow` |

**SlotCalculatorTest** · birim · 7/7 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `slotsStartEvery15MinutesAndTheServiceMustFitTheWindow` |
| Geçti | `overlappingWindowsDoNotProduceDuplicateSlots` |
| Geçti | `noWorkingHoursMeansNoSlots_andInvalidDurationIsRejected` |
| Geçti | `pastStartsAreExcluded` |
| Geçti | `timeOutsideWorkingWindowsIsExcluded` |
| Geçti | `busyIntervalsBlockOverlappingStartsButAdjacentSlotsStayFree` |
| Geçti | `busyIntervalInAnotherOffsetIsComparedByInstant` |

### Denetim izi (`audit`): 9/9

**AccessAuditRuleTest** · birim · 2/2 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `listsSubResourcesAndNonUuidSegments_doNotMatch` |
| Geçti | `criticalRecordPaths_matchWithEntityId` |

**AuditTrailIT** · entegrasyon · 7/7 · 0.6 sn

| | Senaryo |
|:-:|---|
| Geçti | `filters_byActionEntityUserEntityIdAndDate_withUserAndBranchNames` |
| Geçti | `criticalChange_viaApi_appearsInTrail` |
| Geçti | `limit_defaultsTo100_maxIs500` |
| Geçti | `viewingPatientClientAndEncounter_isWrittenToTrail` |
| Geçti | `branchUser_seesOnlyOwnBranchAndOrganizationLevelEntries` |
| Geçti | `unauthorizedRoles_forbidden` |
| Geçti | `failedViews_notFoundOrForbidden_areNotWritten` |

### Kimlik doğrulama ve token (`auth`): 77/77

**AuthControllersTest** · birim · 7/7 · 0.2 sn

| | Senaryo |
|:-:|---|
| Geçti | `loginShouldReturn400WhenBodyInvalid` |
| Geçti | `loginShouldReturn401WhenCredentialsWrong` |
| Geçti | `platformLoginShouldReturnToken` |
| Geçti | `loginShouldReturnTokens` |
| Geçti | `platformMeShouldReturnAdmin` |
| Geçti | `platformMeShouldRequireBearerHeader` |
| Geçti | `refreshShouldValidateBody` |

**AuthServiceTest** · birim · 9/9 · 0.4 sn

| | Senaryo |
|:-:|---|
| Geçti | `meShouldReturnActiveClinicOnly` |
| Geçti | `shouldRejectRefreshWhenUserInactive` |
| Geçti | `shouldLoginWithValidCredentials` |
| Geçti | `shouldRejectWhenPasswordIsInvalid` |
| Geçti | `logoutShouldRevokeAccessTokenAndRefreshFamily` |
| Geçti | `meShouldRejectUnknownUser` |
| Geçti | `shouldRefreshAndIssueNewTokens` |
| Geçti | `shouldRejectWhenOrganizationCodeIsInvalid` |
| Geçti | `shouldRejectWhenUserIsInactive` |

**JwtAuthenticationFilterTest** · birim · 6/6 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `shouldReturn401WhenAuthorizationHeaderMissing` |
| Geçti | `shouldReturn401WhenTokenInvalid` |
| Geçti | `shouldUseFirstClinicWhenHeaderIsMissingAndClearContextAfterRequest` |
| Geçti | `shouldReturn403WhenClinicHeaderMalformedOrUserHasNoClinics` |
| Geçti | `shouldSkipPublicEndpoints` |
| Geçti | `shouldRejectWhenClinicHeaderIsNotInTokenClaim` |

**JwtTokenServiceTest** · birim · 8/8 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `refreshTokenShouldStartWithOrganizationId` |
| Geçti | `shouldRejectExpiredToken` |
| Geçti | `shouldRejectRevokedAccessToken` |
| Geçti | `shouldRejectGarbageToken` |
| Geçti | `shouldCreateAndParsePlatformToken` |
| Geçti | `shouldNotAcceptPlatformTokenAsTenantTokenAndViceVersa` |
| Geçti | `shouldCreateAndParseTenantAccessToken` |
| Geçti | `shouldRejectTokenSignedWithAnotherKey` |

**LogoutControllersTest** · birim · 6/6 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `platformLogoutShouldReturn204WithAndWithoutBody` |
| Geçti | `platformRefreshShouldReturnNewTokens` |
| Geçti | `platformRefreshShouldValidateBody` |
| Geçti | `platformRefreshShouldReturn401WhenTokenInvalid` |
| Geçti | `logoutShouldReturn204AndPassRefreshToken` |
| Geçti | `logoutShouldWorkWithoutBody` |

**OwnerAuthenticationFilterTest** · birim · 4/4 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `publicPortalAuthAndNonPortalPathsAreNotFiltered` |
| Geçti | `ownerTokenIsNotAStaffAccessToken` |
| Geçti | `ownerTokenAuthenticatesPortalRequest` |
| Geçti | `staffAndPlatformTokensAreRejectedOnPortal` |

**PlatformAdminAccessLogMappingTest** · birim · 1/1 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `idShouldBeLongIdentityAndOperationString` |

**PlatformAuthServiceTest** · birim · 10/10 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `refreshShouldPropagateInvalidTokenError` |
| Geçti | `meShouldReturnActiveAdmin` |
| Geçti | `refreshShouldRejectInactiveAdmin` |
| Geçti | `shouldLoginWithValidCredentials` |
| Geçti | `logoutShouldRevokeRefreshToken` |
| Geçti | `refreshShouldRotateAndIssueNewAccessToken` |
| Geçti | `shouldRejectWrongPassword` |
| Geçti | `meShouldRejectInactiveOrMissingAdmin` |
| Geçti | `loginShouldIssueRefreshToken` |
| Geçti | `shouldRejectInactiveAdminAndUnknownEmail` |

**PlatformRefreshTokenServiceTest** · birim · 7/7 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `revokeByRawShouldIgnoreBlankOrUnknownToken` |
| Geçti | `rotateShouldRevokeCurrentAndIssueNewTokenInSameFamily` |
| Geçti | `rotateShouldRejectUnknownToken` |
| Geçti | `issueShouldStoreOnlyHashOfRawToken` |
| Geçti | `rotateShouldRevokeWholeFamilyWhenRevokedTokenIsReused` |
| Geçti | `revokeByRawShouldRevokeActiveTokensOfFamily` |
| Geçti | `rotateShouldRejectExpiredToken` |

**RefreshTokenServiceTest** · birim · 6/6 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `reuseOfRevokedTokenShouldRevokeWholeFamily` |
| Geçti | `shouldRejectExpiredToken` |
| Geçti | `shouldIssueTokenAndStoreOnlyHash` |
| Geçti | `shouldRotateValidTokenAndRevokeOld` |
| Geçti | `shouldRejectUnknownToken` |
| Geçti | `shouldRejectMalformedTokens` |

**UnifiedAuthControllerTest** · birim · 5/5 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `organizationsShouldReturnList` |
| Geçti | `signInShouldReturnPanel` |
| Geçti | `invalidBodyShouldReturn400` |
| Geçti | `badCredentialsShouldReturn401` |
| Geçti | `ambiguousOrganizationShouldReturn409WithOrganizations` |

**UnifiedAuthServiceTest** · birim · 8/8 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `panelPriorityShouldPreferAdminAndExposeAllPanels` |
| Geçti | `noCandidatesShouldFailWithBadCredentials` |
| Geçti | `organizationCodeShouldSkipPlatformAttempt` |
| Geçti | `platformAdminShouldGetPlatformPanel` |
| Geçti | `clientWithoutRolesShouldGetPetOwnerPanel` |
| Geçti | `multipleCandidatesWithSingleMatchShouldLoginThatOne` |
| Geçti | `multipleMatchesShouldThrowAmbiguousOrganization` |
| Geçti | `singleTenantCandidateShouldMapRoleToPanel` |

### Satış ve fatura (`billing`): 23/23

**BillingIT** · entegrasyon · 3/3 · 1.2 sn

| | Senaryo |
|:-:|---|
| Geçti | `draftCanBeVoidedAndListFilters` |
| Geçti | `validationAndSecurity` |
| Geçti | `fullPaymentFlowDraftToPaid` |

**BillingSalesIT** · entegrasyon · 13/13 · 3.2 sn

| | Senaryo |
|:-:|---|
| Geçti | `commission_foodAndMedicationLinesCharged_serviceVaccineAndFreeLinesNot` |
| Geçti | `branchScope_otherGroupCannotSeeSale_otherOrganizationGets404` |
| Geçti | `insufficientStock_returns409_andInvoiceCommissionStockAndCounterStayUnchanged` |
| Geçti | `saleAcceptsServiceVaccineMedicationAndFoodLines_rejectsDiscountAboveGross` |
| Geçti | `commission_trialSubscriptionWaived_activeSubscriptionCharged` |
| Geçti | `concurrentIssuesOfLastUnits_onlyAvailableQuantitySucceeds_stockCommissionAndNumbersConsistent` |
| Geçti | `issueSplitsLotTrackedLineByFefo_totalsPreserved` |
| Geçti | `lineAmountsGeneratedByDatabaseMatchSharedPricingVectors` |
| Geçti | `invoiceNumberIsAssignedAtIssue_sequentialAndGaplessPerOrganization` |
| Geçti | `pdf_isApplicationPdfWithTurkishCharacters_andOtherOrganizationGets404` |
| Geçti | `draftLinesCanBeReplacedInBulk_butNotAfterIssue` |
| Geçti | `payments_partialThenPaid_overpaymentAndDraftPaymentRejected` |
| Geçti | `receptionCanSell_veterinarianGets403` |

**InvoiceLotAllocatorTest** · birim · 2/2 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `discountIsSplitByQuantityAndRemainderGoesToLastPart` |
| Geçti | `tailSkipsQuantityAlreadyGivenToEarlierLinesOfSameProduct` |

**LinePricingTest** · birim · 5/5 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `discountAboveGrossIsRejected` |
| Geçti | `everySharedVectorMatchesGrossDiscountNetTaxAndTotal` |
| Geçti | `percentageDiscountIsConvertedToAmountOnGross` |
| Geçti | `saleTotalsAreSumOfLines_grossMinusDiscountPlusTaxEqualsTotal` |
| Geçti | `noDiscountAndNoTaxRateMeansZero` |

### Hizmet kataloğu (`catalog`): 2/2

**ServiceCatalogIT** · entegrasyon · 2/2 · 0.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `crud_withPermissionChecks` |
| Geçti | `validationIs400_otherOrganizationIs404` |

### Müşteri (hayvan sahibi kartı) (`client`): 20/20

**ClientRegistrationIT** · entegrasyon · 11/11 · 33.6 sn

| | Senaryo |
|:-:|---|
| Geçti | `create_samePhoneOrEmail_returns409UntilConfirmed` |
| Geçti | `create_invalidPhoneOrChannel_returns400` |
| Geçti | `create_person_normalizesPhoneAndBuildsDisplayName` |
| Geçti | `malformedParameters_unknownPathsAndWrongMethods_areClientErrorsNot500` |
| Geçti | `readerCanReadButNotWrite` |
| Geçti | `create_business_requiresCompanyName_personRequiresFirstAndLastName` |
| Geçti | `deactivateAndActivate_toggleFlag` |
| Geçti | `create_requiresClinicHeaderAndWritePermission` |
| Geçti | `update_changesFieldsContactAndAddress_butNotType` |
| Geçti | `list_isPagedSearchableByNameAndPhone_andScopedToClinicGroup` |
| Geçti | `visibility_siblingBranchSees_otherGroupAndOrganizationGet404` |

**ClientServiceTest** · birim · 9/9 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `create_businessDisplayNameIsCompanyName` |
| Geçti | `list_attachesAnimalSummaryAndCount` |
| Geçti | `create_businessRequiresCompanyName` |
| Geçti | `list_phoneVariantsNormalizeToSameCore` |
| Geçti | `create_rejectsMalformedPhone` |
| Geçti | `create_duplicateWithConfirm_inserts` |
| Geçti | `create_duplicateWithoutConfirm_throws409AndDoesNotInsert` |
| Geçti | `create_normalizesPhoneAndEmail` |
| Geçti | `create_personRequiresFirstAndLastName` |

### Şube ve klinik grubu (`clinic`): 6/6

**BranchManagementIT** · entegrasyon · 2/2 · 0.7 sn

| | Senaryo |
|:-:|---|
| Geçti | `branchManagementNeedsPermission_otherOrganizationIs404_validationIs400` |
| Geçti | `newBranchOpensInSameClinicGroup_creatorIsAssigned_andActiveBranchLimitIsEnforced` |

**ClinicGroupIsolationIT** · entegrasyon · 4/4 · 0.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `clinicCannotUseGroupOfAnotherOrganization` |
| Geçti | `otherGroupAndOtherOrganizationCannotSeeClientsOrAnimals` |
| Geçti | `branchesOfSameGroupShareClientsAndAnimals` |
| Geçti | `clinicWithoutGroupShouldBeRejected` |

### Komisyon (`commission`): 7/7

**CommissionPolicySelectorTest** · birim · 7/7 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `trialSubscriptionGetsNoCommissionPolicy` |
| Geçti | [1] status=null |
| Geçti | [2] status=ACTIVE |
| Geçti | [3] status=PAST_DUE |
| Geçti | [4] status=CANCELLED |
| Geçti | [5] status=EXPIRED |
| Geçti | `policyCodesMatchTheValuesTheTriggerUnderstands` |

### Ortak altyapı (`common`): 9/9

**ApiDateTimeTest** · birim · 5/5 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `parse_acceptsApiFormatAndIso` |
| Geçti | `json_deserializesBothFormats` |
| Geçti | `format_showsOnlyDateHourAndMinuteInApiZone` |
| Geçti | `json_serializesDateTimesWithoutSecondsAndKeepsLocalDate` |
| Geçti | `json_rejectsInvalidDateTime` |

**DateTimeFormatIT** · entegrasyon · 3/3 · 0.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `responses_userAndErrorTimestampsUseDateHourMinuteOnly` |
| Geçti | `requests_acceptApiFormatAndIsoAndRejectGarbage` |
| Geçti | `responses_encounterAndHistoryUseDateHourMinuteOnly` |

**TenantAwareTransactionManagerIT** · entegrasyon · 1/1 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `shouldApplyOrganizationRlsByTransactionContext` |

### Muayene (`encounter`): 49/49

**EncounterFlowTest** (Muayene akış türleri (Template Method)) · birim · 7/7 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | cerrahi kabulde anamnez, incelemede kilo ister; operasyon notu yoksa kapatmada uyarır |
| Geçti | aşı ziyareti tanı adımını atlar: incelemeden sonra plan gelir, tanı adımı 409 |
| Geçti | genel akışta sıra dışı adım 409, kapatma tüm adımların zorunlu alanlarını ister |
| Geçti | acil muayene kabulde vücut ısısı ister ve kritik ısıda uyarır; planda uygulanan işlem zorunlu |
| Geçti | tür eşlemesi: kontrol ve tele-tıp genel akışı, aşı/acil/cerrahi kendi akışını kullanır |
| Geçti | aşı ziyareti incelemede kilo ve ısı ister; ateşte uyarı verir |
| Geçti | akış tanımı adımları, girilebilen ve zorunlu alanları JSON adlarıyla verir |

**EncounterIT** · entegrasyon · 25/25 · 7.5 sn

| | Senaryo |
|:-:|---|
| Geçti | `audit_recordsCloseWithActorAndNoMedicalContent` |
| Geçti | `addendum_worksOnClosedEncounterAndKeepsOriginal` |
| Geçti | `crossClinic_animalFromAnotherClinicGroupOrOrganizationIsRejected` |
| Geçti | `appointment_closingEncounterCompletesAppointment` |
| Geçti | `role_receptionCanReadButCannotWriteMedicalFields` |
| Geçti | `sibling_authorizedVetSeesOtherBranchEncounterButCannotChangeIt` |
| Geçti | `flow_validTransitionsReachClosed` |
| Geçti | `events_arePublishedOnlyAfterCommit` |
| Geçti | `attachment_receptionCannotUploadAndClosedEncounterRejects` |
| Geçti | `closedEncounter_cannotBeModifiedOrDeleted` |
| Geçti | `appointment_deletingOpenEncounterReturnsAppointmentToCheckedIn` |
| Geçti | `crossClinic_encounterOfAnotherGroupIsNotFoundById` |
| Geçti | `attachment_typeSizeAndSignatureAreValidated` |
| Geçti | `delete_withoutDeletePermissionReturns403` |
| Geçti | `role_veterinarianWithoutProfileGets422` |
| Geçti | `flow_walkInWithoutComplaintIsRejected` |
| Geçti | `flow_invalidTransitionReturns409` |
| Geçti | `appointment_secondOpenEncounterIsBlocked` |
| Geçti | `delete_encounterWithDependentsReturns409ThenSucceedsWhenEmpty` |
| Geçti | `attachment_uploadDownloadAndTenantIsolation` |
| Geçti | `appointment_cancelledNoShowAndUnconfirmedCannotStartEncounter` |
| Geçti | `sibling_employeeWithoutClinicalPermissionCannotSee` |
| Geçti | `appointment_fromAnotherClinicGroupOrOrganizationIsNotFound` |
| Geçti | `treatment_isAttachedWithNullableProductAndValidated` |
| Geçti | `appointment_fromSiblingBranchInSameGroupCanBeStarted` |

**EncounterStepTest** · birim · 6/6 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `template_validationFailuresAreBusinessRuleErrors` |
| Geçti | `template_skippingAStepIsConflict` |
| Geçti | `template_repeatingAStepIsConflict` |
| Geçti | `template_validSequenceMovesThroughAllStatuses` |
| Geçti | `template_closedEncounterRejectsEveryStep` |
| Geçti | `template_followUpBeforeStartIsRejected` |

**ExaminationFlowIT** (Muayene türleri ve reçete) · entegrasyon · 11/11 · 2.8 sn

| | Senaryo |
|:-:|---|
| Geçti | randevudan aşı ziyareti başlar; kapatınca randevu COMPLETED olur ve kapalı muayene düzenlenemez |
| Geçti | cerrahi anamnez ve kilo ister; operasyon notu yoksa kapatmada uyarı verir |
| Geçti | reçete: resepsiyon 403, kardeş şube 403, başka organizasyon 404 |
| Geçti | reçete kalemi eklenir, listelenir ve silinir; ilaç olmayan ürün reddedilir |
| Geçti | resepsiyon hiçbir türde muayene açamaz (403) |
| Geçti | kapalı muayenede reçete eklenemez/silinemez (409) |
| Geçti | aşı ziyareti tanı adımını atlar; incelemede kilo ve ısı zorunlu, ateşte uyarı verir |
| Geçti | ölçüm aralık dışında ise 400 |
| Geçti | acil muayene kabulde vücut ısısı ister ve kritik ısıda uyarır; planda uygulanan işlem zorunlu |
| Geçti | akış tanımları dört türü ve türe göre adımları döner |
| Geçti | eşzamanlı reçete kalemleri tek reçete başlığında, tekil satır numaralarıyla yazılır |

### Stok (`inventory`): 16/16

**FefoAllocationStrategyTest** · birim · 5/5 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `sameExpiryUsesFirstReceivedFirst` |
| Geçti | `skipsExpiredAndEmptyLotsButAcceptsLotExpiringToday` |
| Geçti | `lotlessAndUndatedStockComesLast` |
| Geçti | `returnsPartialPlanWhenStockIsInsufficient` |
| Geçti | `takesEarliestExpiryFirstAndSplitsAcrossLots` |

**InventoryIT** · entegrasyon · 11/11 · 1.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `consume_usesFefoOrderAndWritesPostedDispense` |
| Geçti | `productCrud_barcodeUniqueWithinOrganization` |
| Geçti | `adjustmentTransferAndMovementHistory` |
| Geçti | `receipt_lotTrackedProductRequiresLotAndExpiry` |
| Geçti | `veterinarianRoleCanReadButNotWriteStock` |
| Geçti | `stockGuard_secondConcurrentPostOfLastUnitIsRejected` |
| Geçti | `stockIsSeparatePerBranch` |
| Geçti | `alerts_lowStockAndExpiringLots_andStockLowEvent` |
| Geçti | `stockNeverGoesNegative_rejectedWith409AndNothingWritten` |
| Geçti | `concurrentConsumption_neverDrivesStockNegative` |
| Geçti | `otherOrganizationGets404` |

### Bildirim (`notification`): 37/37

**ExpoPushGatewayTest** · birim · 3/3 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `emptyInputSendsNothing_andMoreThan100IsRejected` |
| Geçti | `postsMessagesWithBearerToken_andMapsOkAndErrorTicketsInOrder` |
| Geçti | `requestLevelErrorsAndHttpFailuresBecomeGatewayExceptions` |

**InvoiceIssuedNotificationIT** · entegrasyon · 1/1 · 3.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `issuedInvoice_ownerGetsInAppEmailAndPush_withNumberAndTotal` |

**NotificationDeliveryIT** · entegrasyon · 8/8 · 2.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `deviceNotRegistered_tokenIsDeleted_pushFailed_appointmentUnaffected` |
| Geçti | `vaccineRecorded_ownerGetsNextDoseDate_ownerWithoutAppAccountGetsEmailOnly` |
| Geçti | `deliveries_adminSeesOwnOrganizationFilteredAndPaged_otherOrgAndUnauthorizedCannot` |
| Geçti | `appointmentCancelledAndRescheduled_ownerIsNotified_otherTransitionsAreSilent` |
| Geçti | `staffInvite_emailContainsAcceptLinkAndClinicName_tokenIsNotStoredInLog` |
| Geçti | `appointmentConfirmed_ownerGetsInAppEmailAndPush` |
| Geçti | `smtpDown_appointmentStillConfirmed_emailLoggedAsFailed_inAppStillSent` |
| Geçti | `stockLow_onlyStockStaffOfThatBranchGetInAppAndCanReadIt` |

**NotificationDispatcherTest** · birim · 4/4 · 0.6 sn

| | Senaryo |
|:-:|---|
| Geçti | `failingComposerIsLoggedAndSwallowed_nextJobsStillRun` |
| Geçti | `shutdownWaitsForInFlightNotificationJobs` |
| Geçti | `withoutOrganizationContextNothingIsQueued` |
| Geçti | `listenerRoutesEventToItsHandlerOnly_andPropagatesTenantContextToWorker` |

**NotificationPreferenceIT** · entegrasyon · 4/4 · 0.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `ownerDisabledPush_pushIsNotSentButInAppAndEmailAre` |
| Geçti | `disabledInAppPreference_stockAlertIsSkippedForThatUserOnly` |
| Geçti | `invalidPreferenceUpdatesAreRejectedWith400` |
| Geçti | `staffSeesOnlyStaffTypes_defaultsAreEnabled` |

**NotificationServiceTest** · birim · 4/4 · 0.2 sn

| | Senaryo |
|:-:|---|
| Geçti | `failingChannelIsRecordedAsFailed_otherChannelsStillDeliver_noExceptionEscapes` |
| Geçti | `storedBodyIsUsedForTheLog_realBodyGoesToTheChannel` |
| Geçti | `disabledPreference_isSkippedAndNeverDelivered` |
| Geçti | `typeRestrictsChannels_unsupportedRecipientGetsNoRow_duplicateRecipientsAreMerged` |

**PushChannelTest** · birim · 4/4 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `noDeviceReached_throwsSoTheDeliveryIsMarkedFailed` |
| Geçti | `mapsNotificationToMessagesForEveryDevice_inBatchesOfAtMost100` |
| Geçti | `supportsOnlyUsersWithARegisteredDevice` |
| Geçti | `deviceNotRegistered_tokenIsRemoved_partialSuccessStillCountsAsSent` |

**PushDeviceServiceIT** · entegrasyon · 4/4 · 0.7 sn

| | Senaryo |
|:-:|---|
| Geçti | `unregister_onlyOwnDevice_otherwise404` |
| Geçti | `otherOrganizationCannotSeeOrRemoveTheDevice` |
| Geçti | `register_isIdempotent_andMovesTokenToTheNewUser` |
| Geçti | `request_validatesExpoTokenFormatAndPlatform` |

**StaffInvitedNotificationHandlerTest** · birim · 2/2 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `missingEmailOrTokenProducesNothing` |
| Geçti | `composesEmailOnlyInviteWithEncodedAcceptLink` |

**VaccineReminderIT** · entegrasyon · 3/3 · 1.4 sn

| | Senaryo |
|:-:|---|
| Geçti | `manualRun_requiresAdminPermission_andOnlyProcessesCallersOrganization` |
| Geçti | `manualRun_upcomingAndOverdue_ownerNotifiedOnceOnAllChannels_secondRunSendsNothing` |
| Geçti | `concurrentScheduledRuns_produceASingleReminder` |

### Klinik kaydı (`organization`): 5/5

**ClinicSignupIT** · entegrasyon · 5/5 · 0.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `signup_unknownPlanIs400AndCreatesNothing_invalidBodyIs400WithTurkishFieldErrors` |
| Geçti | `signup_withoutPlanCode_usesCheapestActiveMonthlyPlan` |
| Geçti | `signupPlans_arePublic` |
| Geçti | `signup_createsOrganizationBranchAdminRolesAndTrialInOneStep_andReturnsSession` |
| Geçti | `organizationProfile_updateNeedsBranchesManage_andOtherOrganizationIsUntouched` |

### Hasta geçmişi (`patient`): 13/13

**PatientHistoryIT** · entegrasyon · 6/6 · 1.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `otherOrganizationGets404_unauthorizedRoleGets403` |
| Geçti | `allBranchVeterinarianSeesBothBranches_nothingHidden` |
| Geçti | `historyIsChronologicalAndPaged` |
| Geçti | `siblingBranchVeterinarianSeesItsGroup_otherGroupIsHiddenAndCounted` |
| Geçti | `otherGroupVeterinarianSeesOnlyOwnBranch_andLearnsHowManyAreHidden` |
| Geçti | `employeeWithoutClinicalPermissionSeesAppointmentsOnly_clinicalRecordsCounted` |

**PatientHistoryServiceTest** · birim · 3/3 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `withoutClinicalAccessClinicalRowsAreNotQueriedButCounted` |
| Geçti | `hiddenNeverGoesNegative_andInvisibleAnimalIs404` |
| Geçti | `hiddenIsTotalMinusVisiblePerType` |

**PatientRegistryIT** · entegrasyon · 4/4 · 1.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `patientRowsCarryOwnerAndBranch_andSearchByOwnerPhone` |
| Geçti | `otherOrganizationOrGroupGets404_unauthorizedGets403` |
| Geçti | `microchipIsUniqueWithinTheOrganization_butNotAcrossOrganizations` |
| Geçti | `ownerAndPatientListsArePagedWithAtMost200Rows` |

### Platform paneli (`platform`): 8/8

**PlatformPanelIT** · entegrasyon · 8/8 · 2.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `revenueAndCommissionReports_sumKnownDataExactly_byMonthAndClinic` |
| Geçti | `tenants_listPlanStatusAndUsage_withoutMedicalData` |
| Geçti | `updateSubscription_changesPlanAndSuspends_isLoggedInPlatformLog_andValidates` |
| Geçti | `commissionRules_crud_validation_andRecordedAdmin` |
| Geçti | `clinicSession_cannotWriteCatalogTables_evenWithDirectSql` |
| Geçti | `platformToken_cannotReachClinicOrMedicalEndpoints` |
| Geçti | `platformEndpoints_requirePlatformToken_staffTokenIs401` |
| Geçti | `plans_crud_validation_conflicts_andPlatformLog` |

### Hayvan sahibi portalı (`portal`): 20/20

**OwnerPortalIT** · entegrasyon · 17/17 · 2.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `registrationLinksCardsInTwoOrganizationsByEmailAndNormalizedPhone` |
| Geçti | `ownerPicksFreeSlotRequestsAppointmentAndCancelsIt` |
| Geçti | `clinicsShowContactInfoOfLinkedOrganizationsOnly` |
| Geçti | `duplicateEmailIs409AndInvalidRegistrationIs400` |
| Geçti | `staffAppointmentAcceptsOptionalServiceId` |
| Geçti | `preferencesApplyToEveryLinkedOrganization` |
| Geçti | `ownerSeesOnlyOwnAnimalsAcrossOrganizations` |
| Geçti | `concurrentRequestsForTheSameSlotOnlyOneSucceeds` |
| Geçti | `pushDeviceIsRegisteredForEveryLinkedUserAndRemovedOnLogout` |
| Geçti | `invoicesListAndDetailWithTotals` |
| Geçti | `notificationsAreMergedAcrossOrganizationsAndOnlyOwnCanBeMarkedRead` |
| Geçti | `requestRulesDeceased409ForeignAnimal404MissingService400` |
| Geçti | `cardOpenedAfterRegistrationIsLinkedOnNextLogin` |
| Geçti | `foreignRecordsByIdAre404` |
| Geçti | `ownerTokenCannotUseStaffApiAndStaffTokenCannotUsePortal` |
| Geçti | `petProfileHasVisitSummaryWithoutInternalNotesVaccinationsAndSchedule` |
| Geçti | `loginRefreshRotationAndLogout` |

**PortalVaccineScheduleMapperTest** · birim · 3/3 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `protocolDosesNextAndNearestDueAreCarriedOverUnchanged` |
| Geçti | `noNextDueWhenStaffScheduleHasNone` |
| Geçti | `boosterIsMarkedAndOtherVaccinesAreGroupedByNameWithLatestRecord` |

### Rapor (`report`): 22/22

**DashboardIT** · entegrasyon · 3/3 · 0.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `branchSelection_changesCards_andForeignBranchIsForbidden` |
| Geçti | `admin_seesAllCardsOfSelectedBranch` |
| Geçti | `receptionist_seesOnlyPermittedCards` |

**OccupancyCalculatorTest** · birim · 7/7 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `noCapacity_rateIsZero_andRoundingIsHalfUp` |
| Geçti | `sameVetInTwoBranches_isTwoRows_andBookingsWithoutHoursAreIgnored` |
| Geçti | `effectiveDates_limitDays` |
| Geçti | `sundayIsDayZero_likePostgresDow` |
| Geçti | `availableMinutes_areDurationTimesMatchingDays_summedPerVetAndBranch` |
| Geçti | `totalRate_isOverAllRows` |
| Geçti | `reportPeriod_localDays_defaultsAndLimits` |

**ReportIT** · entegrasyon · 12/12 · 0.5 sn

| | Senaryo |
|:-:|---|
| Geçti | `overview_allBranchesOfUser_exactNumbers` |
| Geçti | `otherOrganization_neverIncluded_andCannotBeRequested` |
| Geçti | `stockMovements_netQuantityPerProductAndType` |
| Geçti | `sales_byItemAndDay_onlyIssuedSalesInvoices` |
| Geçti | `branchUser_defaultsToOwnBranches_andCannotRequestSiblingBranch` |
| Geçti | `examinations_byDayBranchVetAndType_localDays` |
| Geçti | `overdueVaccinations_latestDoseOnly_excludesDeceased` |
| Geçti | `invalidRange_orClinic_isBadRequest` |
| Geçti | `branchPerformance_examsAppointmentsRevenueOccupancy` |
| Geçti | `occupancy_perVetAndBranch_fromWorkingHours` |
| Geçti | `overview_branchFilter_limitsToSelectedBranch` |
| Geçti | `receptionist_cannotReadReports` |

### Arama (`search`): 6/6

**GlobalSearchIT** · entegrasyon · 4/4 · 1.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `otherOrganizationSeesNothingAndNoPermissionIsForbidden` |
| Geçti | `findsAnimalAndOwnerByChipNumber` |
| Geçti | `findsClientByName` |
| Geçti | `tooShortQueryRejected` |

**GlobalSearchServiceTest** · birim · 2/2 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `rejectsNonPhone` |
| Geçti | `normalizesPhone` |

### Personel ve çalışma saatleri (`staff`): 15/15

**StaffDomainTest** · birim · 5/5 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `planLimitDecision_mapsToConflictWithMachineReadableCode` |
| Geçti | `invitationStatus_isDerivedFromTimestamps` |
| Geçti | `invitationToken_isRandomUrlSafe_andHashIsDeterministicSha256` |
| Geçti | `codeSlug_foldsTurkishCharacters` |
| Geçti | `weeklySchedule_sortsSlotsAndRejectsInvalidOrOverlappingIntervals` |

**StaffInvitationIT** · entegrasyon · 6/6 · 3.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `reinvitingSameEmailRevokesOldLink_existingUserEmailIs409_validationIs400` |
| Geçti | `expiredRevokedAndUnknownInvitationsAreRejected` |
| Geçti | `concurrentAcceptances_cannotExceedUserLimit` |
| Geçti | `branchManagerCannotInviteClinicAdminOrIntoOtherBranches_receptionistIs403_otherOrganizationIs404` |
| Geçti | `userLimit_appliesToInvitationAcceptanceAndActivation` |
| Geçti | `create_publishesEventWithRawToken_responseHasNoToken_thenPreviewAndAcceptOpenSession` |

**WorkingHoursIT** · entegrasyon · 4/4 · 2.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `sameVeterinarianCannotWorkAtTwoBranchesAtTheSameTime` |
| Geçti | `receptionCanReadButNotChangeWorkingHours` |
| Geçti | `databaseConstraintRejectsOverlapEvenWithoutTheApplication` |
| Geçti | `invalidIntervalsAre400_unassignedVetIs422_otherOrganizationVetIs404` |

### Abonelik (`subscription`): 16/16

**BillingCycleTest** · birim · 4/4 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `runningSubscription_paidEarly_extendsFromCurrentPeriodEnd` |
| Geçti | `pastDueOrCancelled_newPeriodStartsAtPaymentTime` |
| Geçti | `monthEndIsClampedInIstanbulTime` |
| Geçti | `activeButAlreadyEnded_isTreatedAsLapsed` |

**PlanCapacityTest** · birim · 2/2 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `branchesOrUsersAboveLimit_isRejectedWithCodeAndDetails` |
| Geçti | `usageWithinOrEqualToLimits_isAccepted` |

**SubscriptionIT** · entegrasyon · 10/10 · 2.8 sn

| | Senaryo |
|:-:|---|
| Geçti | `paymentAfterPastDue_startsNewPeriodFromPaymentTime` |
| Geçti | `simulatedPayment_movesRenewalOnePeriodForward_andRecordsBillingEvent` |
| Geçti | `rolesWithoutSubscriptionPermissions_get403_onReadAndWrite` |
| Geçti | `renewalJob_marksOnlyEndedPeriodsPastDue_perOrganization_andIsIdempotent` |
| Geçti | `current_showsPlanPeriodRenewalLimitsAndUsage_andActivePlans` |
| Geçti | `changePlan_validation400_unknownOrInactivePlan404_missingClinicHeader400` |
| Geçti | `manualRenewalCheck_isPlatformOnly` |
| Geçti | `cancel_takesEffectAtPeriodEnd_secondCancelIs409_paymentRevokesCancellation` |
| Geçti | `organizationsSeeOnlyTheirOwnSubscriptionAndPayments` |
| Geçti | `changePlan_downgradeBelowUsageIs409AndChangesNothing_fittingPlanAndPeriodChangeApplies` |

### Tenant izolasyonu (`tenant`): 72/72

**AllTablesTenantIsolationIT** · entegrasyon · 6/6 · 6.4 sn

| | Senaryo |
|:-:|---|
| Geçti | `otherClinicRowsAreInvisible_inEveryTableWithClinicId` |
| Geçti | `everyTableIsEitherTenantTableWithForcedRlsAndPolicyOrExplicitlyListedAsNonTenant` |
| Geçti | `noContext_everyRlsTableReturnsZeroRowsWithoutError` |
| Geçti | `otherOrganizationRowsAreInvisible_inEveryTableWithOrganizationId` |
| Geçti | `everyTenantTableWithOrganizationIdIsCoveredByRls` |
| Geçti | `emptyStringContext_everyRlsTableReturnsZeroRowsWithoutError` |

**ClinicMetadataIsolationIT** · entegrasyon · 22/22 · 0.5 sn

| | Senaryo |
|:-:|---|
| Geçti | `metaWrite_canCreateBranchInOwnClinicGroup` |
| Geçti | `metaWrite_cannotCreateBranchInOtherClinicGroup` |
| Geçti | `metaRule3_otherOrganizationUserSeesNoClinicOrClinicGroupOfOrgA` |
| Geçti | `userWrite_updateAndDeleteOfOtherClinicUserAffectZeroRows` |
| Geçti | `metaRule2_clinics_userCannotSeeBranchesOfOtherClinicInSameOrganization` |
| Geçti | `metaRule1_clinics_userSeesAllBranchesOfOwnClinic` |
| Geçti | `userRule4_noContext_usersAndRolesReturnZeroRows` |
| Geçti | `metaRule4_emptyStringContext_clinicTablesReturnZeroRowsWithoutError` |
| Geçti | `metaRule4_noContext_clinicTablesReturnZeroRows` |
| Geçti | `metaWrite_cannotMoveBranchIntoOtherClinicGroup` |
| Geçti | `metaSecurity_securityDefinerFunctionsAreOwnedByRoleThatBypassesRls` |
| Geçti | `userRule2_userClinicRoles_userSeesOnlyOwnClinicAssignments` |
| Geçti | `userFlow_preAuthLoginLookupResolvesIdWithoutExposingOtherRows` |
| Geçti | `userRule2_appUsers_userSeesOnlyOwnClinicUsers` |
| Geçti | `metaRule3_forgedOrganizationContextDoesNotExposeOtherOrganization` |
| Geçti | `metaWrite_updateAndDeleteOfOtherClinicRowsAffectZeroRows` |
| Geçti | `userWrite_cannotUpdateDeleteOrGrantRoleOutsideOwnClinic` |
| Geçti | `metaRule2_clinicGroups_userCannotSeeOtherClinicGroupInSameOrganization` |
| Geçti | `metaWrite_applicationRoleCannotCreateClinicGroup` |
| Geçti | `metaRule4_organizationWithoutUser_clinicTablesReturnZeroRows` |
| Geçti | `metaRule5_platformAdminCanSelectAllClinicsAndGroups` |
| Geçti | `metaRule5_platformAdminCannotWriteClinicsOrGroups` |

**TenantApiIT** · entegrasyon · 20/20 · 1.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `apiRule2_clinicHeaderOfOwnBranch_returns200` |
| Geçti | `apiTokenType_tenantTokenIsRejectedOnPlatformEndpoint` |
| Geçti | `apiMetaRule3_otherOrganizationBranchAndGroupByIdReturn404` |
| Geçti | `apiTokenType_platformTokenWorksOnPlatformEndpoint` |
| Geçti | `login_realCredentialsReturnTokenWithOwnBranch` |
| Geçti | `apiMetaFlows_refreshRotatesTokenAndKeepsUserClinics` |
| Geçti | `apiRule2_clinicHeaderOfOtherClinic_returns403` |
| Geçti | `apiRule3_otherOrganizationUserSeesOnlyOwnOrganization` |
| Geçti | `apiRule2_nonexistentIdAndOtherTenantIdLookIdentical` |
| Geçti | `apiRule1_getByIdOfOwnAndSiblingBranchAppointment_returns200` |
| Geçti | `apiTokenType_platformTokenIsRejectedOnTenantEndpoints` |
| Geçti | `apiMetaRule2_clinicListContainsOnlyOwnClinicBranches` |
| Geçti | `apiMetaRule2_otherClinicBranchAndGroupByIdReturn404` |
| Geçti | `apiRule2_getByIdOfOtherClinicAppointment_returns404NotForbidden` |
| Geçti | `apiMetaRule1_siblingBranchByIdReturns200` |
| Geçti | `apiMetaRule2_clinicGroupListContainsOnlyOwnClinic` |
| Geçti | `apiRule2_3_listContainsOnlyOwnClinicAppointments` |
| Geçti | `apiAuth_missingOrInvalidTokenReturns401` |
| Geçti | `apiMetaFlows_loginAndMeStillWorkAfterClinicMetadataNarrowing` |
| Geçti | `apiRule3_getByIdOfOtherOrganizationAppointment_returns404NotForbidden` |

**TenantRlsIT** · entegrasyon · 24/24 · 0.8 sn

| | Senaryo |
|:-:|---|
| Geçti | `rule4_emptyStringContext_returnsZeroRowsWithoutError` |
| Geçti | `rule2_select_otherClinicDataIsInvisible_listAndById` |
| Geçti | `rule2_insert_patientWithForeignClinicIdContextIsRejected` |
| Geçti | `rule3_select_otherOrganizationDataIsInvisible` |
| Geçti | `rule5_platformAdmin_updateAffectsZeroRows` |
| Geçti | `rule5_platformAdmin_canSelectAllTenants` |
| Geçti | `rule1_select_branchUserSeesPatientsAndAppointmentsOfSiblingBranch` |
| Geçti | `rule3_select_orgAUserCannotReadOrgBEvenByClaimingOrgBContext` |
| Geçti | `rule4_partialContext_organizationOnlyWithoutUserReturnsZeroRows` |
| Geçti | `rule5_unknownOrInactivePlatformAdminId_seesNothing` |
| Geçti | `rule4_pooledConnectionReuse_doesNotLeakPreviousRequestContext` |
| Geçti | `rule3_writeToOtherOrganizationAffectsZeroRowsOrIsRejected` |
| Geçti | `rule4_noContext_writesAffectZeroRowsOrAreRejected` |
| Geçti | `rule2_delete_otherClinicRowsAffectZeroRows` |
| Geçti | `rule2_insert_cannotInsertAppointmentIntoOtherClinicBranch_withCheck` |
| Geçti | `rule2_update_cannotMoveOwnAppointmentIntoOtherClinic_withCheck` |
| Geçti | `rule4_noContext_selectReturnsZeroRowsWithoutError` |
| Geçti | `rule1_update_branchUserCanModifyPatientOfSiblingBranch` |
| Geçti | `rule5_platformAdmin_insertIsRejected` |
| Geçti | `rule1_delete_branchUserCanDeleteAppointmentOfSiblingBranch` |
| Geçti | `rule2_update_otherClinicRowsAffectZeroRows` |
| Geçti | `rule5_platformAdmin_deleteAffectsZeroRows` |
| Geçti | `rule1_insert_branchUserCanBookAppointmentForPatientRegisteredAtSiblingBranch` |
| Geçti | `rule2_insert_cannotInsertAppointmentIntoOtherClinicBranchEvenForOwnPatient` |

### Kullanıcı ve rol (`user`): 31/31

**RoleGrantPolicyTest** · birim · 3/3 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `managingClinicAdminsAndOtherBranchStaffIsRestricted` |
| Geçti | `onlyClinicAdminGrantsClinicAdminRole` |
| Geçti | `branchManagerAssignsOnlyToOwnBranches` |

**StaffManagementIT** · entegrasyon · 5/5 · 2.3 sn

| | Senaryo |
|:-:|---|
| Geçti | `otherOrganizationStaffIs404_validationIs400` |
| Geçti | `branchManagerCannotGrantClinicAdminOrTouchClinicAdmins_butManagesOwnBranchStaff` |
| Geçti | `permissionMatrix_listsTurkishRoleNamesAndPermissionDescriptions_forAnyStaff` |
| Geçti | `lastActiveClinicAdminIsProtected` |
| Geçti | `branchManagerOnlyManagesStaffOfOwnBranches` |

**UserManagementIT** · entegrasyon · 15/15 · 3.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `firstLogin_forcesPasswordChangeThenAllowsNormalUse` |
| Geçti | `visibility_siblingBranchUserVisible_otherGroupAndOrganizationReturn404` |
| Geçti | `list_containsOnlySameClinicGroupUsers` |
| Geçti | `roles_listsOnlyOwnOrganizationRolesWithPermissionCodes` |
| Geçti | `create_sameEmailInOtherOrganizationIsAllowed` |
| Geçti | `deactivate_lastActiveManagerOfClinicGroupIsRejected` |
| Geçti | `create_branchOutsideCallerClinicGroupOrOrganization_returns422AndLeavesNoUser` |
| Geçti | `clinicRoles_addAndEnd_keepsHistoryAndRequiresAtLeastOneActiveRole` |
| Geçti | `create_duplicateEmailInOrganization_returns409` |
| Geçti | `create_withoutAssignmentOrWithWeakPassword_returns400` |
| Geçti | `deactivate_blocksLoginAndRefresh_activateRestoresLogin` |
| Geçti | `create_returnsUserWithMustChangePasswordAndAssignment` |
| Geçti | `deactivate_selfIsRejected` |
| Geçti | `create_withoutUsersManagePermission_returns403` |
| Geçti | `update_changesNameAndPhoneOnly` |

**UserServiceTest** · birim · 5/5 · 0.1 sn

| | Senaryo |
|:-:|---|
| Geçti | `deactivate_lastManagerOfGroupIsRejected` |
| Geçti | `create_existingEmailIsConflictAndNothingIsWritten` |
| Geçti | `create_invisibleClinicIsBusinessRuleViolation` |
| Geçti | `deactivate_closesAssignmentsAndRevokesRefreshTokens` |
| Geçti | `deactivate_selfIsRejected` |

**VeterinarianProfileIT** · entegrasyon · 3/3 · 0.9 sn

| | Senaryo |
|:-:|---|
| Geçti | `duplicateProfileOrLicenseReturns409` |
| Geçti | `manager_createsProfileForUserWithoutOne` |
| Geçti | `userOfAnotherGroupOrOrganizationIsNotFoundAndNonManagerIsForbidden` |

### Aşı (`vaccine`): 38/38

**VaccinationIT** · entegrasyon · 14/14 · 2.8 sn

| | Senaryo |
|:-:|---|
| Geçti | `record_receptionCannotWriteAndVetWithoutProfileGets422` |
| Geçti | `delete_vaccineOfClosedEncounterReturns409` |
| Geçti | `template_isGeneratedPerSpeciesFromApprovedProtocols` |
| Geçti | `history_isChronologicalPagedAndCombinesEncounterVaccineAndTreatment` |
| Geçti | `record_draftOrWrongSpeciesProtocolIsRejected` |
| Geçti | `protocol_managementRequiresPermissionAndApprovalNeedsVetProfile` |
| Geçti | `record_closedEncounterRejectsNewVaccine` |
| Geçti | `nextDose_isComputedFromTemplateAndBoosterAfterLastDose` |
| Geçti | `nextDose_vetCanOverrideButNotBeforeAdministration` |
| Geçti | `delete_requiresPermissionAndWritesAuditWithoutMedicalContent` |
| Geçti | `crossClinic_encounterOfAnotherGroupOrOrgIsRejectedAndRecordsAreHidden` |
| Geçti | `seed_defaultProtocolsAreDraftUntilVetApproves` |
| Geçti | `due_overdueAndUpcomingAreListedAndLatestRecordSupersedesOlderOne` |
| Geçti | `record_otherBranchOfSameGroupCannotAddToEncounterButSeesRecords` |

**VaccineDraftFactoryTest** (Tür bazında aşı şablonu taslağı (Factory Method)) · birim · 4/4 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | dört tür için ayrı fabrika seçilir, diğer türler genel fabrikaya düşer |
| Geçti | hazır takvimi olmayan tür boş taslak üretir |
| Geçti | kedi, tavşan ve kuş farklı taslaklar üretir; liste ilk doz yaşına göre sıralıdır |
| Geçti | köpek taslağı: karma 8. hafta, 21 gün arayla 3 doz, yıllık rapel; kuduz 12. hafta |

**VaccineScheduleCalculatorTest** (Aşı takvimi hesabı) · birim · 4/4 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | ikinci doz, ilk dozun planlanan değil gerçekten yapıldığı tarihten hesaplanır |
| Geçti | seri tamamlanınca rapel son dozdan hesaplanır; hekimin verdiği vade önceliklidir |
| Geçti | protokol dışı aşılar ayrı listelenir, adı eşleşen protokolsüz kayıt seriye sayılır, en yakın vade seçilir |
| Geçti | yapılmamış dozdan sonraki doz tarihsiz planlı kalır, gecikmiş sayılmaz |

**VaccineScheduleFactoryTest** · birim · 6/6 · 0.0 sn

| | Senaryo |
|:-:|---|
| Geçti | `nextDose_isEmptyWithoutBoosterOrProtocol` |
| Geçti | `template_appliesSpeciesMinimumAgeForFirstDose` |
| Geçti | `template_adultAnimalIsEligibleAndUnknownBirthDateIsNotRestricted` |
| Geçti | `nextDose_usesNextDoseIntervalThenBooster` |
| Geçti | `factory_picksSpeciesSpecificImplementation` |
| Geçti | `template_onlyContainsApprovedProtocolsOfTheAnimalsSpecies` |

**VaccineTemplateIT** (Aşı şablonları, stoklu aşı kaydı ve aşı takvimi) · entegrasyon · 10/10 · 2.7 sn

| | Senaryo |
|:-:|---|
| Geçti | hayvan takvimi: sonraki doz gerçekten yapılan önceki dozdan hesaplanır, geciken doz işaretlenir |
| Geçti | eşzamanlı ürünlü aşı kayıtları stoğu aşmaz: fazlası 409 alır, kayıt ve hareket sayısı stokla eşittir |
| Geçti | fabrika köpek, kedi, tavşan ve kuş için farklı onaysız taslaklar üretir |
| Geçti | kullanılmamış taslak silinir; onaylı protokol silinemez (409) |
| Geçti | vefat etmiş hastaya aşı kaydı eklenemez (409) |
| Geçti | yaklaşan (N gün) ve geciken aşılar sahip bilgisiyle listelenir; başka organizasyon görmez |
| Geçti | kalem değişikliği onayı sıfırlar: yeni taslak sürüm oluşur, eski sürüm kullanılamaz |
| Geçti | onaysız şablon kalemiyle aşı kaydedilemez |
| Geçti | ürünle aşı stoktan FEFO ile düşer, kayda düşülen lot yazılır; yetersiz stokta 409 ve hiçbir şey yazılmaz |
| Geçti | aşı kaydı lot ve uygulama tarihini tutar, VaccineRecordedEvent yayınlanır |

### Web (`apps/web`, Vitest): 38/38

**apps/web/src/lib/format.test.ts**

| | Senaryo |
|:-:|---|
| Geçti | money (kuruş → TL) › 123450 → ₺1.234,50 |
| Geçti | money (kuruş → TL) › 0 → ₺0,00 |
| Geçti | money (kuruş → TL) › 5 → ₺0,05 |
| Geçti | money (kuruş → TL) › -1230 → -₺12,30 |
| Geçti | money (kuruş → TL) › 100000000 → ₺1.000.000,00 |
| Geçti | money (kuruş → TL) › null/undefined sıfır gösterilir |
| Geçti | toKurus (TL girişi → kuruş) › 12.5 → 1250 |
| Geçti | toKurus (TL girişi → kuruş) › 12,5 → 1250 |
| Geçti | toKurus (TL girişi → kuruş) › 12.50 → 1250 |
| Geçti | toKurus (TL girişi → kuruş) › 0,29 → 29 |
| Geçti | toKurus (TL girişi → kuruş) › 1.1 → 110 |
| Geçti | toKurus (TL girişi → kuruş) › 1234 → 123400 |
| Geçti | toKurus (TL girişi → kuruş) › 0 → 0 |
| Geçti | toKurus (TL girişi → kuruş) › money ile gidiş-dönüş tutarlıdır |
| Geçti | toKurus (TL girişi → kuruş) › sayı olmayan girdi NaN döner (form doğrulaması yakalar) |
| Geçti | percent (baz puan → yüzde) › 2000 → %20 |
| Geçti | percent (baz puan → yüzde) › 1000 → %10 |
| Geçti | percent (baz puan → yüzde) › 150 → %1,5 |
| Geçti | percent (baz puan → yüzde) › 25 → %0,25 |
| Geçti | percent (baz puan → yüzde) › 0 → %0 |
| Geçti | tarih biçimleri › boş değer tire |
| Geçti | tarih biçimleri › yerel saatle gün.ay.yıl ve saat:dakika |
| Geçti | ageFrom › doğum tarihi yoksa tire |
| Geçti | ageFrom › 1 yaşından küçükse ay |
| Geçti | ageFrom › 12 ay ve üzeri tam yaş (aşağı yuvarlanır) |

**apps/web/src/components/admin/pricing.test.ts**

| | Senaryo |
|:-:|---|
| Geçti | priceLine (canlı önizleme) › KDV hariç fiyat: brüt, net, KDV ve KDV dahil satır toplamı |
| Geçti | priceLine (canlı önizleme) › KDV satır bazında yuvarlanır (yarım kuruş yukarı) |
| Geçti | priceLine (canlı önizleme) › KDV oranı 0 olabilir |
| Geçti | priceLine (canlı önizleme) › indirim brütü aşarsa satır geçersiz işaretlenir ve tutarlar negatife düşmez |
| Geçti | priceLine (canlı önizleme) › indirim brüte eşitse geçerlidir (ücretsiz satır) |
| Geçti | saleTotals › ara toplam − indirim + KDV = genel toplam = Σ satır toplamı |
| Geçti | saleTotals › boş satış sıfırdır |
| Geçti | backend (Java LinePricing + DB) ile ortak vektörler › her satır vektörü backend ile birebir aynı (brüt, net, KDV, toplam) |
| Geçti | backend (Java LinePricing + DB) ile ortak vektörler › satış toplamları backend ile aynı |
| Geçti | backend (Java LinePricing + DB) ile ortak vektörler › backend 422 ile reddettiği satırı (indirim > brüt) önizleme geçersiz işaretler |

**apps/web/src/components/clinical/vaccineApi.test.ts**

| | Senaryo |
|:-:|---|
| Geçti | generateTemplateDraft › hazır takvimi olan türde taslak üretir |
| Geçti | generateTemplateDraft › hazır takvimi olmayan türde (422) boş şablon açar |
| Geçti | generateTemplateDraft › diğer hataları yukarı iletir |
