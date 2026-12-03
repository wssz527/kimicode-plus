package browserstore

import "testing"

func TestCookieConflictDoesNotUseBrowserStoreID(t *testing.T) {
	chromeSource := CookieCandidate{SourceBrowser: "Chrome", SourceStoreID: "0", Target: CookieIdentity{Domain: ".Example.COM", Path: "/", Name: "session", TargetPartition: "test-target"}}
	edgeSource := CookieCandidate{SourceBrowser: "Edge", SourceStoreID: "profile-2-store", Target: CookieIdentity{Domain: "example.com", Path: "/", Name: "session", TargetPartition: "test-target"}}
	chrome, edge := chromeSource.Target, edgeSource.Target
	if chrome.ConflictKey() != edge.ConflictKey() {
		t.Fatal("browser store identity must not hide destination cookie collision")
	}
	edge.TargetPartition = "another-target"
	if chrome.ConflictKey() == edge.ConflictKey() {
		t.Fatal("different target sessions must not collide")
	}
	edge.TargetPartition = chrome.TargetPartition
	edge.PartitionKey = "https://partition.example"
	if chrome.ConflictKey() == edge.ConflictKey() {
		t.Fatal("partitioned cookies must stay distinct")
	}
}
