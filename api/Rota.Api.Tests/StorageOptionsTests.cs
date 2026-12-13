using Rota.Api.Storage;
using Xunit;

namespace Rota.Api.Tests;

public class StorageOptionsTests
{
    [Fact]
    public void R2_is_used_unless_a_service_url_is_set()
    {
        var r2 = new R2Options { AccountId = "acc", BucketName = "b", AccessKeyId = "k", SecretAccessKey = "s" };
        Assert.True(r2.IsConfigured);
        Assert.Equal("https://acc.r2.cloudflarestorage.com", r2.Endpoint);

        var minio = new R2Options { ServiceUrl = "https://files.example.gov.my/", BucketName = "b", AccessKeyId = "k", SecretAccessKey = "s" };
        Assert.True(minio.IsConfigured);
        Assert.Equal("https://files.example.gov.my", minio.Endpoint);

        Assert.False(new R2Options { BucketName = "b", AccessKeyId = "k", SecretAccessKey = "s" }.IsConfigured);
    }
}
